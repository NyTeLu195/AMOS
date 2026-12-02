using System.Globalization;
using System.Text;

namespace Amos.Modules.Heroes.Application;

/// <summary>
/// Name normalization used only for first-link (BR-HERO-003) and external-id re-link (BR-HERO-016):
/// trim, collapse whitespace, case-insensitive, diacritics removed, apostrophe variants unified.
/// Never used for fuzzy/partial matching.
/// </summary>
public static class HeroNameNormalizer
{
    public static string Normalize(string? name)
    {
        if (string.IsNullOrWhiteSpace(name)) return string.Empty;
        var decomposed = CollapseWhitespace(name).Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(decomposed.Length);
        foreach (var c in decomposed)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.NonSpacingMark) continue;
            sb.Append(c switch
            {
                '’' or '‘' or 'ʼ' or '´' or '`' or '′' => '\'',
                'đ' or 'Đ' => 'd',
                _ => c,
            });
        }
        return sb.ToString().Normalize(NormalizationForm.FormC).ToLowerInvariant();
    }

    /// <summary>Trims and collapses internal whitespace runs to a single space (display value is otherwise kept as-is).</summary>
    public static string CollapseWhitespace(string value)
    {
        var sb = new StringBuilder(value.Length);
        var pendingSpace = false;
        foreach (var c in value)
        {
            if (char.IsWhiteSpace(c))
            {
                pendingSpace = sb.Length > 0;
                continue;
            }
            if (pendingSpace) sb.Append(' ');
            pendingSpace = false;
            sb.Append(c);
        }
        return sb.ToString();
    }
}
