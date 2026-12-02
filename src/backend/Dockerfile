# AMOS backend (ASP.NET Core .NET 10). Build context: repository root.
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY Directory.Build.props Amos.sln ./
COPY src/backend/ src/backend/
RUN dotnet restore src/backend/Amos.Host/Amos.Host.csproj
RUN dotnet publish src/backend/Amos.Host/Amos.Host.csproj -c Release -o /app/publish --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
ENV ASPNETCORE_URLS=http://+:8080 \
    Storage__Root=/data
RUN mkdir -p /data && chown -R app:app /data
USER app
COPY --from=build /app/publish .
EXPOSE 8080
ENTRYPOINT ["dotnet", "Amos.Host.dll"]
