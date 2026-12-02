using System.Globalization;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Text.Json;
using System.Text.Json.Serialization;
using Amos.BuildingBlocks.Persistence;
using Amos.Modules.Sync.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Metadata;

namespace Amos.Modules.Sync.Application;

public sealed class SyncOptions
{
    public const string Section = "Sync";

    public SyncRole Role { get; set; } = SyncRole.Standalone;
    /// <summary>Identity of this server in versions. Cloud and every Local Server need a distinct value.</summary>
    public Guid NodeId { get; set; }
    /// <summary>Local Server: base URL of Cloud (https in production).</summary>
    public string? CloudUrl { get; set; }
    /// <summary>Local Server: secret key issued by Cloud Admin for <see cref="NodeId"/> (configure via secrets/env, never in source).</summary>
    public string? NodeKey { get; set; }
    public int IntervalSeconds { get; set; } = 2;
    public int HeartbeatSeconds { get; set; } = 5;
    public int MaxBackoffSeconds { get; set; } = 60;
    public int BatchSize { get; set; } = 200;
    /// <summary>Cloud: replica data is Stale when its Local Server has not confirmed for this long (§41.3).</summary>
    public int StaleAfterSeconds { get; set; } = 20;
    public int RequestTimeoutSeconds { get; set; } = 30;

    public bool Enabled => Role != SyncRole.Standalone;

    public void Validate()
    {
        if (Role == SyncRole.Standalone) return;
        if (NodeId == Guid.Empty) throw new InvalidOperationException("Sync:NodeId must be configured when Sync:Role is Cloud or Local");
        if (Role == SyncRole.Local && (string.IsNullOrWhiteSpace(CloudUrl) || string.IsNullOrWhiteSpace(NodeKey)))
            throw new InvalidOperationException("Sync:CloudUrl and Sync:NodeKey must be configured on a Local Server");
    }
}

public enum MergePolicy
{
    /// <summary>Concurrent changes become conflicts.</summary>
    None,
    /// <summary>Nullable fields only move from null to a value (delivery/read/acknowledge timestamps): concurrent changes are merged.</summary>
    FillNulls,
}

/// <summary>Replication metadata of one entity type, derived from the EF model.</summary>
public sealed class SyncTypeInfo
{
    public required IEntityType EntityType { get; init; }
    public string Name => EntityType.Name;
    public string ClrName => EntityType.ClrType.Name;
    /// <summary>Identity-keyed rows are matched by the <see cref="AmosDbContext.SyncIdProperty"/> alternate key.</summary>
    public required bool UsesSyncId { get; init; }
    public required IReadOnlyList<IProperty> KeyProperties { get; init; }
    public required IReadOnlyList<IProperty> ValueProperties { get; init; }
    public required IReadOnlyList<INavigation> OwnedNavigations { get; init; }
    public int Rank { get; set; }
    /// <summary>Writable on any server regardless of the tournament write lease.</summary>
    public bool LeaseExempt { get; init; }
    /// <summary>Replicated Local → Cloud only (never pulled, never in snapshots).</summary>
    public bool PushOnly { get; init; }
    public MergePolicy Merge { get; init; }
    /// <summary>
    /// Activity timestamps updated independently on each server (e.g. last login). Differences in these fields alone
    /// are not conflicts: the latest value wins.
    /// </summary>
    public IReadOnlySet<string> LatestWins { get; init; } = new HashSet<string>();
}

/// <summary>Which entity types are replicated and how rows are keyed/serialized (built once from the EF model).</summary>
public sealed class SyncModel
{
    internal static readonly JsonSerializerOptions Json = new()
    {
        Converters = { new JsonStringEnumConverter() },
        NumberHandling = JsonNumberHandling.AllowNamedFloatingPointLiterals,
    };

    private static readonly HashSet<string> TimestampProperties = [nameof(BuildingBlocks.Domain.IAuditable.CreatedAt), nameof(BuildingBlocks.Domain.IAuditable.UpdatedAt)];
    private static readonly HashSet<string> LeaseExemptTypes = ["AuditLog", "NotificationRecipient", nameof(SessionRevocationNotice)];
    private static readonly HashSet<string> PushOnlyTypes = ["AuditLog"];
    private static readonly Dictionary<string, MergePolicy> MergePolicies = new() { ["NotificationRecipient"] = MergePolicy.FillNulls };
    private static readonly Dictionary<string, HashSet<string>> LatestWinsFields = new()
    {
        ["User"] = ["LastLoginAt"],
        ["Device"] = ["LastConnectedAt"],
    };

    private readonly Dictionary<string, SyncTypeInfo> _byName;
    private readonly Dictionary<IEntityType, SyncTypeInfo> _byType;

    public IReadOnlyList<SyncTypeInfo> Types { get; }

    public SyncModel(IModel model)
    {
        var syncAssembly = typeof(SyncModel).Assembly;
        var types = new List<SyncTypeInfo>();
        foreach (var et in model.GetEntityTypes())
        {
            if (et.IsOwned() || et.FindPrimaryKey() is null) continue;
            if (Attribute.IsDefined(et.ClrType, typeof(NotSynchronizedAttribute))) continue;
            if (et.ClrType.Assembly == syncAssembly && et.ClrType != typeof(SessionRevocationNotice)) continue;
            var pk = et.FindPrimaryKey()!;
            var usesSyncId = et.FindProperty(AmosDbContext.SyncIdProperty) is not null;
            var keyProps = usesSyncId ? [et.FindProperty(AmosDbContext.SyncIdProperty)!] : pk.Properties.ToList();
            var values = et.GetProperties()
                .Where(p => !p.IsConcurrencyToken || p.ClrType != typeof(byte[]))
                .Where(p => !(usesSyncId && pk.Properties.Contains(p)))
                .Where(p => !keyProps.Contains(p))
                .ToList();
            types.Add(new SyncTypeInfo
            {
                EntityType = et,
                UsesSyncId = usesSyncId,
                KeyProperties = keyProps,
                ValueProperties = values,
                OwnedNavigations = et.GetNavigations().Where(n => n.TargetEntityType.IsOwned() && !n.IsCollection).ToList(),
                LeaseExempt = LeaseExemptTypes.Contains(et.ClrType.Name),
                PushOnly = PushOnlyTypes.Contains(et.ClrType.Name),
                Merge = MergePolicies.GetValueOrDefault(et.ClrType.Name),
                LatestWins = LatestWinsFields.GetValueOrDefault(et.ClrType.Name) ?? [],
            });
        }

        _byType = types.ToDictionary(t => t.EntityType);
        ComputeRanks(types);
        Types = types.OrderBy(t => t.Rank).ThenBy(t => t.Name, StringComparer.Ordinal).ToList();
        _byName = Types.ToDictionary(t => t.Name, StringComparer.Ordinal);
    }

    public SyncTypeInfo? Find(IEntityType entityType) => _byType.GetValueOrDefault(entityType);
    public SyncTypeInfo? Find(string name) => _byName.GetValueOrDefault(name);
    public SyncTypeInfo? FindByClrName(string clrName) => Types.FirstOrDefault(t => t.ClrName == clrName);

    /// <summary>Parents before children (by foreign keys between replicated types).</summary>
    private void ComputeRanks(List<SyncTypeInfo> types)
    {
        var visiting = new HashSet<SyncTypeInfo>();
        int Rank(SyncTypeInfo t)
        {
            if (t.Rank > 0) return t.Rank;
            if (!visiting.Add(t)) return 1; // cycle: broken here (the apply engine retries constraint failures)
            var parents = t.EntityType.GetForeignKeys()
                .Select(fk => fk.PrincipalEntityType)
                .Where(p => p != t.EntityType)
                .Select(p => _byType.GetValueOrDefault(p))
                .Where(p => p is not null);
            t.Rank = 1 + parents.Select(p => Rank(p!)).DefaultIfEmpty(0).Max();
            visiting.Remove(t);
            return t.Rank;
        }
        foreach (var t in types) Rank(t);
    }

    // ------------------------------------------------------------------ keys

    public string KeyOf(SyncTypeInfo info, EntityEntry entry) =>
        JsonSerializer.Serialize(info.KeyProperties.Select(p => entry.Property(p.Name).CurrentValue).ToArray(), Json);

    public object?[] ParseKey(SyncTypeInfo info, string key)
    {
        using var doc = JsonDocument.Parse(key);
        var items = doc.RootElement.EnumerateArray().ToList();
        if (items.Count != info.KeyProperties.Count) throw new FormatException("Key arity mismatch");
        return info.KeyProperties.Select((p, i) => items[i].Deserialize(p.ClrType, Json)).ToArray();
    }

    // ------------------------------------------------------------------ payloads

    public string PayloadOf(SyncTypeInfo info, EntityEntry entry)
    {
        var values = new Dictionary<string, object?>(StringComparer.Ordinal);
        foreach (var p in info.KeyProperties) values[p.Name] = entry.Property(p.Name).CurrentValue;
        foreach (var p in info.ValueProperties) values[p.Name] = entry.Property(p.Name).CurrentValue;
        foreach (var nav in info.OwnedNavigations)
        {
            var owned = entry.Reference(nav.Name).CurrentValue;
            values[nav.Name] = owned is null ? null : OwnedValues(nav.TargetEntityType, owned);
        }
        return JsonSerializer.Serialize(values, Json);
    }

    private static Dictionary<string, object?> OwnedValues(IEntityType ownedType, object owned)
    {
        var values = new Dictionary<string, object?>(StringComparer.Ordinal);
        foreach (var p in OwnedProperties(ownedType)) values[p.Name] = p.GetGetter().GetClrValue(owned);
        return values;
    }

    private static IEnumerable<IProperty> OwnedProperties(IEntityType ownedType) =>
        ownedType.GetProperties().Where(p => !p.IsShadowProperty() && !p.IsPrimaryKey());

    /// <summary>Writes a payload into a tracked entry (keys are set separately before tracking).</summary>
    public void ApplyPayload(SyncTypeInfo info, EntityEntry entry, string payload)
    {
        using var doc = JsonDocument.Parse(payload);
        var root = doc.RootElement;
        foreach (var p in info.ValueProperties)
            if (root.TryGetProperty(p.Name, out var v)) entry.Property(p.Name).CurrentValue = Convert(v, p.ClrType);
        foreach (var nav in info.OwnedNavigations)
        {
            if (!root.TryGetProperty(nav.Name, out var v)) continue;
            var reference = entry.Reference(nav.Name);
            if (v.ValueKind == JsonValueKind.Null)
            {
                if (reference.CurrentValue is not null) reference.CurrentValue = null;
                continue;
            }
            var target = reference.CurrentValue ?? CreateInstance(nav.TargetEntityType.ClrType);
            foreach (var p in OwnedProperties(nav.TargetEntityType))
                if (v.TryGetProperty(p.Name, out var ov)) SetClrValue(p, target, Convert(ov, p.ClrType));
            if (reference.CurrentValue is null) reference.CurrentValue = target;
        }
    }

    /// <summary>Creates an untracked entity with its key set (CLR key properties) ready to be added.</summary>
    public object CreateEntity(SyncTypeInfo info, object?[] key)
    {
        var entity = CreateInstance(info.EntityType.ClrType);
        if (!info.UsesSyncId)
            for (var i = 0; i < key.Length; i++) SetClrValue(info.KeyProperties[i], entity, key[i]);
        return entity;
    }

    private static object CreateInstance(Type type)
    {
        try
        {
            return Activator.CreateInstance(type, nonPublic: true)!;
        }
        catch (MissingMethodException)
        {
            return RuntimeHelpers.GetUninitializedObject(type);
        }
    }

    private static void SetClrValue(IPropertyBase property, object target, object? value)
    {
        if (property.FieldInfo is { } field) field.SetValue(target, value);
        else if (property.PropertyInfo is { } prop)
            (prop.GetSetMethod(nonPublic: true) ?? throw new InvalidOperationException($"{property.Name} is not settable")).Invoke(target, [value]);
        else throw new InvalidOperationException($"{property.DeclaringType.DisplayName()}.{property.Name} has no CLR member");
    }

    private static object? Convert(JsonElement value, Type type) => value.Deserialize(type, Json);

    // ------------------------------------------------------------------ comparison / merge

    /// <summary>Same business content (timestamps ignored; datetime/decimal compared with database precision).</summary>
    public static bool SameContent(string? a, string? b, IReadOnlySet<string>? ignore = null)
    {
        if (a is null || b is null) return a == b;
        using var da = JsonDocument.Parse(a);
        using var db = JsonDocument.Parse(b);
        return SameObject(da.RootElement, db.RootElement, topLevel: true, ignore);
    }

    private static bool SameObject(JsonElement a, JsonElement b, bool topLevel, IReadOnlySet<string>? ignore = null)
    {
        var names = a.EnumerateObject().Select(p => p.Name).Union(b.EnumerateObject().Select(p => p.Name));
        foreach (var name in names)
        {
            if (topLevel && (TimestampProperties.Contains(name) || ignore?.Contains(name) == true)) continue;
            var hasA = a.TryGetProperty(name, out var va);
            var hasB = b.TryGetProperty(name, out var vb);
            if (!hasA || !hasB) return false;
            if (!SameValue(va, vb)) return false;
        }
        return true;
    }

    private static bool SameValue(JsonElement a, JsonElement b)
    {
        if (a.ValueKind != b.ValueKind) return false;
        switch (a.ValueKind)
        {
            case JsonValueKind.Object:
                return SameObject(a, b, topLevel: false);
            case JsonValueKind.Number:
                return Math.Abs(a.GetDecimal() - b.GetDecimal()) < 0.0001m;
            case JsonValueKind.String:
                var sa = a.GetString();
                var sb = b.GetString();
                if (sa == sb) return true;
                return DateTime.TryParse(sa, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var ta) &&
                       DateTime.TryParse(sb, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var tb) &&
                       Math.Abs((ta - tb).TotalMilliseconds) <= 1;
            default:
                return a.GetRawText() == b.GetRawText();
        }
    }

    /// <summary>Takes the later value of each field in <paramref name="fields"/> (ISO timestamps, null = oldest); other fields from current.</summary>
    public static string MergeLatest(string current, string incoming, IReadOnlySet<string> fields)
    {
        var cur = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(current, Json)!;
        var inc = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(incoming, Json)!;
        foreach (var field in fields)
        {
            if (!inc.TryGetValue(field, out var i) || i.ValueKind != JsonValueKind.String) continue;
            if (!cur.TryGetValue(field, out var c) || c.ValueKind != JsonValueKind.String ||
                (DateTime.TryParse(i.GetString(), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var ti) &&
                 DateTime.TryParse(c.GetString(), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var tc) && ti > tc))
                cur[field] = i;
        }
        return JsonSerializer.Serialize(cur, Json);
    }

    /// <summary><see cref="MergePolicy.FillNulls"/>: values present on either side win over null; otherwise current is kept.</summary>
    public static string MergeFillNulls(string current, string incoming)
    {
        var cur = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(current, Json)!;
        var inc = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(incoming, Json)!;
        foreach (var (name, value) in inc)
            if (!cur.TryGetValue(name, out var c) || (c.ValueKind == JsonValueKind.Null && value.ValueKind != JsonValueKind.Null))
                cur[name] = value;
        return JsonSerializer.Serialize(cur, Json);
    }

    // ------------------------------------------------------------------ referenced files

    private static readonly System.Text.RegularExpressions.Regex FilePathPattern = new(
        @"(?<![A-Za-z0-9/_-])((?:[a-z0-9-]+/[0-9a-f]{2}|hero-assets/[A-Za-z0-9_-]{1,64}/[A-Za-z]{1,32})/[0-9a-f]{64}\.[a-z0-9]{2,5})(?![A-Za-z0-9/])",
        System.Text.RegularExpressions.RegexOptions.Compiled);

    /// <summary>Content-addressed storage paths referenced by payloads (files are transferred with the rows).</summary>
    public static IEnumerable<string> FilePaths(string? payload) =>
        payload is null ? [] : FilePathPattern.Matches(payload).Select(m => m.Groups[1].Value).Distinct();
}
