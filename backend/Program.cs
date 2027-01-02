using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

var rawDbUrl = Environment.GetEnvironmentVariable("DATABASE_URL")
    ?? builder.Configuration.GetConnectionString("DefaultConnection")
    ?? "Host=localhost;Port=5432;Database=appdb;Username=postgres;Password=postgres";

string BuildNpgsqlConnectionString(string url)
{
    if (!url.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase) &&
        !url.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase))
    {
        return url;
    }
    var uri = new Uri(url);
    var userInfo = uri.UserInfo.Split(':', 2);
    var user = Uri.UnescapeDataString(userInfo[0]);
    var pass = userInfo.Length > 1 ? Uri.UnescapeDataString(userInfo[1]) : "";
    var port = uri.Port > 0 ? uri.Port : 5432;
    var db = uri.AbsolutePath.TrimStart('/');
    return $"Host={uri.Host};Port={port};Database={db};Username={user};Password={pass};SSL Mode=Require;Trust Server Certificate=true";
}

builder.Services.AddDbContext<AppDbContext>(opt =>
    opt.UseNpgsql(BuildNpgsqlConnectionString(rawDbUrl)));

builder.Services.AddCors(opt =>
{
    opt.AddDefaultPolicy(policy =>
        policy.AllowAnyOrigin().AllowAnyHeader().AllowAnyMethod());
});

var app = builder.Build();
app.UseCors();

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    db.Database.EnsureCreated();
    db.Database.ExecuteSqlRaw("""
        ALTER TABLE "Roles" ADD COLUMN IF NOT EXISTS "IsBattingRole" BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE "Roles" ADD COLUMN IF NOT EXISTS "MinPosition" INT;
        ALTER TABLE "Roles" ADD COLUMN IF NOT EXISTS "MaxPosition" INT;
        ALTER TABLE "Roles" ADD COLUMN IF NOT EXISTS "HiddenFromSelection" BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE "Roles" ADD COLUMN IF NOT EXISTS "DisplayOrder" INT NOT NULL DEFAULT 0;

        CREATE TABLE IF NOT EXISTS "RoleLinks" (
            "Id" SERIAL PRIMARY KEY,
            "SourceRoleId" INT NOT NULL REFERENCES "Roles"("Id") ON DELETE CASCADE,
            "TargetRoleId" INT NOT NULL REFERENCES "Roles"("Id") ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS "RatingSnapshots" (
            "Id" SERIAL PRIMARY KEY,
            "PlayerRoleId" INT NOT NULL REFERENCES "PlayerRoles"("Id") ON DELETE CASCADE,
            "ChangedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS "RatingSnapshotItems" (
            "Id" SERIAL PRIMARY KEY,
            "RatingSnapshotId" INT NOT NULL REFERENCES "RatingSnapshots"("Id") ON DELETE CASCADE,
            "AttributeName" TEXT NOT NULL,
            "Score" INT NOT NULL
        );

        ALTER TABLE "TeamPlayers" ADD COLUMN IF NOT EXISTS "RoleId" INT;
        ALTER TABLE "TeamPlayers" ADD COLUMN IF NOT EXISTS "BattingRoleId" INT;
        ALTER TABLE "TeamPlayers" ADD COLUMN IF NOT EXISTS "Position" INT;
        ALTER TABLE "TeamPlayers" ADD COLUMN IF NOT EXISTS "Performance" INT NOT NULL DEFAULT 0;
        ALTER TABLE "TeamPlayers" ADD COLUMN IF NOT EXISTS "SelectionTeamId" INT;
        
        CREATE TABLE IF NOT EXISTS "TeamPlayerSelectionRatings" (
            "Id" SERIAL PRIMARY KEY,
            "TeamPlayerId" INT NOT NULL REFERENCES "TeamPlayers"("Id") ON DELETE CASCADE,
            "RoleAttributeId" INT NOT NULL REFERENCES "RoleAttributes"("Id") ON DELETE CASCADE,
            "Score" INT NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS "AdminSettings" (
            "Id" INT PRIMARY KEY,
            "Password" TEXT NOT NULL
        );
        INSERT INTO "AdminSettings" ("Id", "Password")
        VALUES (1, 'admin')
        ON CONFLICT ("Id") DO NOTHING;

        CREATE TABLE IF NOT EXISTS "AppUsers" (
            "Token" VARCHAR(6) PRIMARY KEY,
            "Username" TEXT UNIQUE,
            "Password" TEXT,
            "IsRegistered" BOOLEAN NOT NULL DEFAULT FALSE,
            "IsActive" BOOLEAN NOT NULL DEFAULT TRUE,
            "IsAdmin" BOOLEAN NOT NULL DEFAULT FALSE,
            "CreatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE "AppUsers" ADD COLUMN IF NOT EXISTS "IsAdmin" BOOLEAN NOT NULL DEFAULT FALSE;

        CREATE TABLE IF NOT EXISTS "UserPlayerAttributeRatings" (
            "Id" SERIAL PRIMARY KEY,
            "UserToken" VARCHAR(6) NOT NULL REFERENCES "AppUsers"("Token") ON DELETE CASCADE,
            "PlayerRoleId" INT NOT NULL REFERENCES "PlayerRoles"("Id") ON DELETE CASCADE,
            "RoleAttributeId" INT NOT NULL REFERENCES "RoleAttributes"("Id") ON DELETE CASCADE,
            "Score" INT NOT NULL DEFAULT 0,
            UNIQUE ("UserToken", "PlayerRoleId", "RoleAttributeId")
        );

        CREATE TABLE IF NOT EXISTS "SelectionLogs" (
            "Id" SERIAL PRIMARY KEY,
            "Username" TEXT NOT NULL,
            "ActionText" TEXT NOT NULL,
            "CreatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        ALTER TABLE "Roles" ADD COLUMN IF NOT EXISTS "IsBowlingRole" BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE "PlayerRoles" ADD COLUMN IF NOT EXISTS "ChoiceType" INT;

        DROP TABLE IF EXISTS "RatingSnapshotItems";
        DROP TABLE IF EXISTS "RatingSnapshots";

    """);
}

static async Task LogScreen4Action(AppDbContext db, HttpRequest req, string actionText)
{
    var username = req.Headers["X-User-Name"].FirstOrDefault();
    if (string.IsNullOrWhiteSpace(username)) return;
    db.SelectionLogs.Add(new SelectionLog
    {
        Username = username.Trim(),
        ActionText = actionText,
        CreatedAt = DateTime.UtcNow
    });
    await db.SaveChangesAsync();
}

app.MapGet("/api/health", () => Results.Ok(new { status = "healthy" }));

// --- 1. ROLES & ATTRIBUTES ---

app.MapGet("/api/roles", async (AppDbContext db) =>
{
    var roles = await db.Roles
        .Include(r => r.Attributes)
        .Include(r => r.LinkedRoles)
            .ThenInclude(rl => rl.TargetRole)
        .OrderBy(r => r.DisplayOrder)
        .ThenBy(r => r.Id)
                .Select(r => new
        {
            r.Id,
            r.Name,
            r.IsBattingRole,
            r.IsBowlingRole,
            r.MinPosition,
            r.MaxPosition,
            r.HiddenFromSelection,
            r.DisplayOrder,
            Attributes = r.Attributes.Select(a => new { a.Id, a.Name }).ToList(),
            LinkedRoles = r.LinkedRoles.Select(rl => new
            {
                LinkId = rl.Id,
                RoleId = rl.TargetRoleId,
                RoleName = rl.TargetRole.Name
            }).ToList()
        })
        .ToListAsync();
    return Results.Ok(roles);
});

app.MapPost("/api/roles", async (CreateRoleDto dto, AppDbContext db) =>
{
    if (string.IsNullOrWhiteSpace(dto.Name))
        return Results.BadRequest("Role name is required.");
    if (dto.IsBattingRole && dto.IsBowlingRole)
        return Results.BadRequest("A role cannot be both a Batting Role and a Bowling Role.");

    int? minPos = null;
    int? maxPos = null;
    if (dto.IsBattingRole)
    {
        var rawMin = Math.Clamp(dto.MinPosition ?? 1, 1, 11);
        var rawMax = Math.Clamp(dto.MaxPosition ?? 11, 1, 11);
        minPos = Math.Min(rawMin, rawMax);
        maxPos = Math.Max(rawMin, rawMax);

        var overlapping = await db.Roles
            .Where(r => r.IsBattingRole && r.MinPosition != null && r.MaxPosition != null)
            .FirstOrDefaultAsync(r => r.MinPosition <= maxPos && r.MaxPosition >= minPos);

        if (overlapping is not null)
        {
            return Results.BadRequest(
                $"Position range {minPos}–{maxPos} overlaps with existing Batting Role '{overlapping.Name}' ({overlapping.MinPosition}–{overlapping.MaxPosition})."
            );
        }
    }

    var role = new Role
    {
        Name = dto.Name.Trim(),
        IsBattingRole = dto.IsBattingRole,
        IsBowlingRole = dto.IsBowlingRole,
        MinPosition = minPos,
        MaxPosition = maxPos,
        HiddenFromSelection = dto.HiddenFromSelection,
        DisplayOrder = dto.DisplayOrder,
        Attributes = dto.Attributes
            .Where(a => !string.IsNullOrWhiteSpace(a))
            .Select(a => new RoleAttribute { Name = a.Trim() })
            .ToList()
    };

    db.Roles.Add(role);
    await db.SaveChangesAsync();
    return Results.Created("/api/roles/" + role.Id, new { role.Id, role.Name });
});

app.MapPut("/api/roles/{id:int}/order", async (int id, UpdateRoleOrderDto dto, AppDbContext db) =>
{
    var role = await db.Roles.FindAsync(id);
    if (role is null) return Results.NotFound();
    role.DisplayOrder = dto.DisplayOrder;
    await db.SaveChangesAsync();
    return Results.NoContent();
});

app.MapPost("/api/roles/{roleId:int}/attributes", async (int roleId, CreateAttributeDto dto, AppDbContext db) =>
{
    var role = await db.Roles.FindAsync(roleId);
    if (role is null) return Results.NotFound();
    if (string.IsNullOrWhiteSpace(dto.Name)) return Results.BadRequest("Attribute name required.");

    var attr = new RoleAttribute { RoleId = roleId, Name = dto.Name.Trim() };
    db.RoleAttributes.Add(attr);
    await db.SaveChangesAsync();
    return Results.Created("/api/attributes/" + attr.Id, attr);
});

app.MapPost("/api/roles/{sourceRoleId:int}/links", async (int sourceRoleId, CreateRoleLinkDto dto, AppDbContext db) =>
{
    if (sourceRoleId == dto.TargetRoleId)
        return Results.BadRequest("A role cannot link to itself.");

    var sourceRole = await db.Roles.FindAsync(sourceRoleId);
    var targetRole = await db.Roles.FindAsync(dto.TargetRoleId);
    if (sourceRole is null || targetRole is null)
        return Results.NotFound("Source or target role not found.");

    var exists = await db.RoleLinks.AnyAsync(rl => rl.SourceRoleId == sourceRoleId && rl.TargetRoleId == dto.TargetRoleId);
    if (exists) return Results.BadRequest("Role is already linked.");

    var link = new RoleLink { SourceRoleId = sourceRoleId, TargetRoleId = dto.TargetRoleId };
    db.RoleLinks.Add(link);
    await db.SaveChangesAsync();
    return Results.Created("/api/role-links/" + link.Id, new { LinkId = link.Id, RoleId = targetRole.Id, RoleName = targetRole.Name });
});

app.MapDelete("/api/role-links/{linkId:int}", async (int linkId, AppDbContext db) =>
{
    var link = await db.RoleLinks.FindAsync(linkId);
    if (link is null) return Results.NotFound();
    db.RoleLinks.Remove(link);
    await db.SaveChangesAsync();
    return Results.NoContent();
});

app.MapDelete("/api/roles/{id:int}", async (int id, AppDbContext db) =>
{
    var role = await db.Roles.FindAsync(id);
    if (role is null) return Results.NotFound();
    db.Roles.Remove(role);
    await db.SaveChangesAsync();
    return Results.NoContent();
});
// --- 2. PLAYERS & RATINGS ---

app.MapGet("/api/players", async (AppDbContext db) =>
{
    var allUserRatings = await db.UserPlayerAttributeRatings.ToListAsync();

    var players = await db.Players
        .Include(p => p.PlayerRoles)
            .ThenInclude(pr => pr.Role)
                .ThenInclude(r => r.Attributes)
        .Include(p => p.PlayerRoles)
            .ThenInclude(pr => pr.Ratings)
        .Include(p => p.TeamAssignments)
            .ThenInclude(tp => tp.Team)
                .ThenInclude(t => t.Selection)
        .Include(p => p.TeamAssignments)
            .ThenInclude(tp => tp.SelectionRatings)
        .OrderBy(p => p.Id)
        .ToListAsync();

    var result = players.Select(p => new
    {
        p.Id,
        p.Name,
        Roles = p.PlayerRoles
            .OrderBy(pr => pr.Role.DisplayOrder)
            .ThenBy(pr => pr.Role.Id)
            .Select(pr => new
            {
                PlayerRoleId = pr.Id,
                pr.RoleId,
                RoleName = pr.Role.Name,
                IsBattingRole = pr.Role.IsBattingRole,
                IsBowlingRole = pr.Role.IsBowlingRole,
                pr.ChoiceType,
                DisplayOrder = pr.Role.DisplayOrder,
                Attributes = pr.Role.Attributes.Select(attr =>
                {
                    var matchingUserScores = allUserRatings
                        .Where(ur => ur.PlayerRoleId == pr.Id && ur.RoleAttributeId == attr.Id)
                        .Select(ur => (double)ur.Score)
                        .ToList();

                    var baseScore = pr.Ratings.FirstOrDefault(rt => rt.RoleAttributeId == attr.Id)?.Score ?? 0;
                    double avgScore = matchingUserScores.Count > 0
                        ? Math.Round(matchingUserScores.Average(), 2)
                        : baseScore;

                    return new
                    {
                        AttributeId = attr.Id,
                        AttributeName = attr.Name,
                        Score = avgScore,
                        BaseScore = baseScore,
                        UserScores = allUserRatings
                            .Where(ur => ur.PlayerRoleId == pr.Id && ur.RoleAttributeId == attr.Id)
                            .ToDictionary(ur => ur.UserToken, ur => ur.Score)
                    };
                }).ToList()
            }).ToList(),
        TeamAssignments = p.TeamAssignments.Select(tp => new
        {
            TeamPlayerId = tp.Id,
            TeamId = tp.SelectionTeamId,
            TeamName = tp.Team.Name,
            SelectionId = tp.Team.SelectionId,
            SelectionName = tp.Team.Selection.Name,
            tp.Position,
            tp.Performance,
            SelectionRatings = tp.SelectionRatings.Select(sr => new
            {
                sr.RoleAttributeId,
                sr.Score
            }).ToList()
        }).ToList()
    });

    return Results.Ok(result);
});


app.MapPost("/api/players", async (CreatePlayerDto dto, AppDbContext db) =>
{
    if (string.IsNullOrWhiteSpace(dto.Name))
        return Results.BadRequest("Player name is required.");

    var player = new Player { Name = dto.Name.Trim() };
    db.Players.Add(player);
    await db.SaveChangesAsync();
    return Results.Created("/api/players/" + player.Id, new { player.Id, player.Name });
});

app.MapPost("/api/players/{playerId:int}/roles", async (int playerId, AssignRoleDto dto, AppDbContext db) =>
{
    var player = await db.Players.FindAsync(playerId);
    var role = await db.Roles.Include(r => r.Attributes).FirstOrDefaultAsync(r => r.Id == dto.RoleId);
    if (player is null || role is null) return Results.NotFound();

    var exists = await db.PlayerRoles.AnyAsync(pr => pr.PlayerId == playerId && pr.RoleId == dto.RoleId);
    if (exists) return Results.BadRequest("Role already assigned to player.");

    var playerRole = new PlayerRole
    {
        PlayerId = playerId,
        RoleId = dto.RoleId,
        Ratings = role.Attributes.Select(attr =>
        {
            var incoming = dto.Ratings?.FirstOrDefault(r => r.AttributeId == attr.Id);
            var clampedScore = Math.Clamp(incoming?.Score ?? 0, 0, 10);
            return new PlayerAttributeRating
            {
                RoleAttributeId = attr.Id,
                Score = clampedScore
            };
        }).ToList()
    };

    db.PlayerRoles.Add(playerRole);
    await db.SaveChangesAsync();
    return Results.Created("/api/player-roles/" + playerRole.Id, new { playerRole.Id });
});

app.MapPut("/api/users/{token}/player-roles/{playerRoleId:int}/ratings", async (string token, int playerRoleId, List<AttributeRatingInputDto> items, AppDbContext db) =>
{
    var user = await db.AppUsers.FindAsync(token);
    if (user is null) return Results.NotFound("User not found.");

    var pr = await db.PlayerRoles
        .Include(x => x.Role)
            .ThenInclude(r => r.Attributes)
        .FirstOrDefaultAsync(x => x.Id == playerRoleId);
    if (pr is null) return Results.NotFound("Player role not found.");

    var player = await db.Players.FindAsync(pr.PlayerId);
    var playerName = player?.Name ?? $"Player #{pr.PlayerId}";

    var existing = await db.UserPlayerAttributeRatings
        .Where(ur => ur.UserToken == token && ur.PlayerRoleId == playerRoleId)
        .ToListAsync();

    var changes = new List<string>();

    foreach (var item in items)
    {
        var clamped = Math.Clamp(item.Score, 0, 10);
        var attrName = pr.Role.Attributes.FirstOrDefault(a => a.Id == item.AttributeId)?.Name ?? $"Attr #{item.AttributeId}";
        var match = existing.FirstOrDefault(e => e.RoleAttributeId == item.AttributeId);
        int oldScore = match?.Score ?? 0;

        if (match is not null)
        {
            if (oldScore != clamped)
                changes.Add($"{attrName}: {oldScore} → {clamped}");
            match.Score = clamped;
        }
        else
        {
            if (clamped != 0)
                changes.Add($"{attrName}: 0 → {clamped}");
            db.UserPlayerAttributeRatings.Add(new UserPlayerAttributeRating
            {
                UserToken = token,
                PlayerRoleId = playerRoleId,
                RoleAttributeId = item.AttributeId,
                Score = clamped
            });
        }
    }

    if (changes.Count > 0)
    {
        db.SelectionLogs.Add(new SelectionLog
        {
            Username = user.Username ?? token,
            ActionText = $"[Screen 3] Updated '{playerName}' ({pr.Role.Name}) ratings — {string.Join(", ", changes)}",
            CreatedAt = DateTime.UtcNow
        });
    }

    await db.SaveChangesAsync();
    return Results.Ok();
});

app.MapPut("/api/player-roles/{id:int}/choice", async (int id, UpdatePlayerRoleChoiceDto dto, AppDbContext db) =>
{
    if (dto.ChoiceType is not null && dto.ChoiceType != 1 && dto.ChoiceType != 2)
        return Results.BadRequest("ChoiceType must be 1 (1st Choice), 2 (2nd Choice), or null.");

    var pr = await db.PlayerRoles
        .Include(x => x.Role)
        .FirstOrDefaultAsync(x => x.Id == id);
    if (pr is null) return Results.NotFound("Player role not found.");

    if (dto.ChoiceType is int choice)
    {
        if (!pr.Role.IsBattingRole && !pr.Role.IsBowlingRole)
            return Results.BadRequest("Only Batting or Bowling roles can be marked as 1st or 2nd Choice.");

        var siblingRoles = await db.PlayerRoles
            .Include(x => x.Role)
            .Where(x => x.PlayerId == pr.PlayerId && x.Id != pr.Id && x.ChoiceType == choice)
            .ToListAsync();

        bool conflict = pr.Role.IsBattingRole
            ? siblingRoles.Any(x => x.Role.IsBattingRole)
            : siblingRoles.Any(x => x.Role.IsBowlingRole);

        if (conflict)
        {
            string category = pr.Role.IsBattingRole ? "Batting" : "Bowling";
            string label = choice == 1 ? "1st Choice" : "2nd Choice";
            return Results.BadRequest($"This player already has a {label} for {category} roles. Clear the existing one first.");
        }
    }

    pr.ChoiceType = dto.ChoiceType;
    await db.SaveChangesAsync();
    return Results.NoContent();
});


app.MapDelete("/api/player-roles/{id:int}", async (int id, AppDbContext db) =>
{
    var pr = await db.PlayerRoles.FindAsync(id);
    if (pr is null) return Results.NotFound();
    db.PlayerRoles.Remove(pr);
    await db.SaveChangesAsync();
    return Results.NoContent();
});

app.MapDelete("/api/players/{id:int}", async (int id, AppDbContext db) =>
{
    var player = await db.Players.FindAsync(id);
    if (player is null) return Results.NotFound();
    db.Players.Remove(player);
    await db.SaveChangesAsync();
    return Results.NoContent();
});
// --- 4. SELECTIONS & TEAMS ---

app.MapGet("/api/selections", async (AppDbContext db) =>
{
    var selections = await db.Selections
        .Include(s => s.Teams)
            .ThenInclude(t => t.TeamPlayers)
                .ThenInclude(tp => tp.Player)
        .Include(s => s.Teams)
            .ThenInclude(t => t.TeamPlayers)
                .ThenInclude(tp => tp.Role)
        .Include(s => s.Teams)
            .ThenInclude(t => t.TeamPlayers)
                .ThenInclude(tp => tp.BattingRole)
        .Include(s => s.Teams)
            .ThenInclude(t => t.TeamPlayers)
                .ThenInclude(tp => tp.SelectionRatings)
        .OrderByDescending(s => s.IsActive)
        .ThenBy(s => s.Id)
        .ToListAsync();

    var result = selections.Select(s => new
    {
        s.Id,
        s.Name,
        s.IsActive,
        Teams = s.Teams.OrderBy(t => t.Id).Select(t => new
        {
            t.Id,
            t.Name,
            Players = t.TeamPlayers.OrderBy(tp => tp.Position ?? 99).Select(tp => new
            {
                TeamPlayerId = tp.Id,
                tp.PlayerId,
                PlayerName = tp.Player.Name,
                tp.RoleId,
                RoleName = tp.Role != null ? tp.Role.Name : null,
                tp.BattingRoleId,
                BattingRoleName = tp.BattingRole != null ? tp.BattingRole.Name : null,
                tp.Position,
                tp.Performance,
                SelectionRatings = tp.SelectionRatings.Select(sr => new
                {
                    sr.RoleAttributeId,
                    sr.Score
                }).ToList()
            }).ToList()
        }).ToList()
    });

    return Results.Ok(result);
});

app.MapPost("/api/selections", async (CreateSelectionDto dto, AppDbContext db, HttpRequest req) =>
{
    if (string.IsNullOrWhiteSpace(dto.Name))
        return Results.BadRequest("Selection name is required.");

    var sel = new Selection { Name = dto.Name.Trim(), IsActive = true };
    db.Selections.Add(sel);
    await db.SaveChangesAsync();
    await LogScreen4Action(db, req, $"Created selection '{sel.Name}'");
    return Results.Created("/api/selections/" + sel.Id, new { sel.Id, sel.Name, sel.IsActive });
});

app.MapPut("/api/selections/{id:int}/status", async (int id, UpdateSelectionStatusDto dto, AppDbContext db, HttpRequest req) =>
{
    var sel = await db.Selections.FindAsync(id);
    if (sel is null) return Results.NotFound();
    sel.IsActive = dto.IsActive;
    await db.SaveChangesAsync();
    await LogScreen4Action(db, req, $"Marked selection '{sel.Name}' as {(sel.IsActive ? "Active" : "Inactive")}");
    return Results.NoContent();
});

app.MapDelete("/api/selections/{id:int}", async (int id, AppDbContext db, HttpRequest req) =>
{
    var sel = await db.Selections.FindAsync(id);
    if (sel is null) return Results.NotFound();
    var selName = sel.Name;
    db.Selections.Remove(sel);
    await db.SaveChangesAsync();
    await LogScreen4Action(db, req, $"Deleted selection '{selName}'");
    return Results.NoContent();
});

app.MapPost("/api/selections/{id:int}/copy", async (int id, CopySelectionDto dto, AppDbContext db, HttpRequest req) =>
{
    if (string.IsNullOrWhiteSpace(dto.Name))
        return Results.BadRequest("New selection name is required.");

    var source = await db.Selections
        .Include(s => s.Teams)
            .ThenInclude(t => t.TeamPlayers)
                .ThenInclude(tp => tp.SelectionRatings)
        .FirstOrDefaultAsync(s => s.Id == id);

    if (source is null) return Results.NotFound();

    var copy = new Selection
    {
        Name = dto.Name.Trim(),
        IsActive = true,
        Teams = source.Teams.Select(t => new SelectionTeam
        {
            Name = t.Name,
            TeamPlayers = t.TeamPlayers.Select(tp => new TeamPlayer
            {
                PlayerId = tp.PlayerId,
                RoleId = tp.RoleId,
                BattingRoleId = tp.BattingRoleId,
                Position = tp.Position,
                Performance = tp.Performance,
                SelectionRatings = tp.SelectionRatings.Select(sr => new TeamPlayerSelectionRating
                {
                    RoleAttributeId = sr.RoleAttributeId,
                    Score = sr.Score
                }).ToList()
            }).ToList()
        }).ToList()
    };

    db.Selections.Add(copy);
    await db.SaveChangesAsync();
    await LogScreen4Action(db, req, $"Copied selection '{source.Name}' to '{copy.Name}'");
    return Results.Created("/api/selections/" + copy.Id, new { copy.Id, copy.Name });
});
app.MapPost("/api/selections/{selectionId:int}/teams", async (int selectionId, CreateTeamDto dto, AppDbContext db, HttpRequest req) =>
{
    var sel = await db.Selections.FindAsync(selectionId);
    if (sel is null) return Results.NotFound();
    if (string.IsNullOrWhiteSpace(dto.Name)) return Results.BadRequest("Team name is required.");

    var team = new SelectionTeam { SelectionId = selectionId, Name = dto.Name.Trim() };
    db.SelectionTeams.Add(team);
    await db.SaveChangesAsync();
    await LogScreen4Action(db, req, $"Added team '{team.Name}' to selection '{sel.Name}'");
    return Results.Created("/api/teams/" + team.Id, new { team.Id, team.Name });
});

app.MapDelete("/api/teams/{teamId:int}", async (int teamId, AppDbContext db, HttpRequest req) =>
{
    var team = await db.SelectionTeams.FindAsync(teamId);
    if (team is null) return Results.NotFound();
    var teamName = team.Name;
    db.SelectionTeams.Remove(team);
    await db.SaveChangesAsync();
    await LogScreen4Action(db, req, $"Deleted team '{teamName}'");
    return Results.NoContent();
});

app.MapPut("/api/team-players/{teamPlayerId:int}/selection-ratings", async (int teamPlayerId, SaveSelectionRatingsDto dto, AppDbContext db, HttpRequest req) =>
{
    var tp = await db.TeamPlayers
        .Include(x => x.Player)
        .Include(x => x.Team)
        .Include(x => x.SelectionRatings)
        .FirstOrDefaultAsync(x => x.Id == teamPlayerId);

    if (tp is null) return Results.NotFound();

    tp.Performance = Math.Clamp(dto.Performance, 0, 10);

    foreach (var item in dto.Ratings)
    {
        var clamped = Math.Clamp(item.Score, 0, 10);
        var existing = tp.SelectionRatings.FirstOrDefault(sr => sr.RoleAttributeId == item.AttributeId);
        if (existing is not null)
        {
            existing.Score = clamped;
        }
        else
        {
            db.TeamPlayerSelectionRatings.Add(new TeamPlayerSelectionRating
            {
                TeamPlayerId = teamPlayerId,
                RoleAttributeId = item.AttributeId,
                Score = clamped
            });
        }
    }

    await db.SaveChangesAsync();
    await LogScreen4Action(db, req, $"Updated selection ratings & performance ({tp.Performance}/10) for '{tp.Player.Name}' in '{tp.Team.Name}'");
    return Results.NoContent();
});

app.MapDelete("/api/team-players/{teamPlayerId:int}", async (int teamPlayerId, AppDbContext db, HttpRequest req) =>
{
    var tp = await db.TeamPlayers
        .Include(x => x.Player)
        .Include(x => x.Team)
        .FirstOrDefaultAsync(x => x.Id == teamPlayerId);
    if (tp is null) return Results.NotFound();

    var playerName = tp.Player.Name;
    var teamName = tp.Team.Name;
    db.TeamPlayers.Remove(tp);
    await db.SaveChangesAsync();
    await LogScreen4Action(db, req, $"Removed '{playerName}' from team '{teamName}'");
    return Results.NoContent();
});
app.MapPost("/api/teams/{teamId:int}/players", async (int teamId, AssignTeamPlayerDto dto, AppDbContext db, HttpRequest req) =>
{
    var team = await db.SelectionTeams
        .Include(t => t.Selection)
        .Include(t => t.TeamPlayers)
            .ThenInclude(tp => tp.Player)
        .Include(t => t.TeamPlayers)
            .ThenInclude(tp => tp.Role)
        .Include(t => t.TeamPlayers)
            .ThenInclude(tp => tp.BattingRole)
        .FirstOrDefaultAsync(t => t.Id == teamId);

    if (team is null) return Results.NotFound("Team not found.");

    var player = await db.Players
        .Include(p => p.PlayerRoles)
            .ThenInclude(pr => pr.Role)
                .ThenInclude(r => r.Attributes)
        .Include(p => p.PlayerRoles)
            .ThenInclude(pr => pr.Role)
                .ThenInclude(r => r.LinkedRoles)
        .Include(p => p.PlayerRoles)
            .ThenInclude(pr => pr.Ratings)
        .FirstOrDefaultAsync(p => p.Id == dto.PlayerId);

    if (player is null) return Results.NotFound("Player not found.");

    bool alreadyInSelection = await db.TeamPlayers
        .Include(tp => tp.Team)
        .AnyAsync(tp => tp.PlayerId == dto.PlayerId && tp.Team.SelectionId == team.SelectionId);

    if (alreadyInSelection && dto.ReplaceTeamPlayerId is null)
        return Results.BadRequest("Player is already assigned to a team in this selection.");

    int CalcPlayerRolePts(Player p, int roleId)
    {
        var pr = p.PlayerRoles.FirstOrDefault(x => x.RoleId == roleId);
        if (pr is null) return 0;
        var baseSum = pr.Role.Attributes.Sum(a => pr.Ratings.FirstOrDefault(rt => rt.RoleAttributeId == a.Id)?.Score ?? 0);
        var linkedSum = pr.Role.LinkedRoles.Sum(lnk =>
        {
            var linkedPr = p.PlayerRoles.FirstOrDefault(x => x.RoleId == lnk.TargetRoleId);
            return linkedPr is null ? 0 : linkedPr.Role.Attributes.Sum(a => linkedPr.Ratings.FirstOrDefault(rt => rt.RoleAttributeId == a.Id)?.Score ?? 0);
        });
        return baseSum + linkedSum;
    }

    var battingPrs = player.PlayerRoles
        .Where(pr => pr.Role.IsBattingRole)
        .OrderByDescending(pr => CalcPlayerRolePts(player, pr.RoleId))
        .ToList();

    Role? chosenBattingRole = null;
    if (dto.RoleId is not null)
    {
        var selectedPr = player.PlayerRoles.FirstOrDefault(pr => pr.RoleId == dto.RoleId);
        if (selectedPr is not null && selectedPr.Role.IsBattingRole)
            chosenBattingRole = selectedPr.Role;
    }
    chosenBattingRole ??= battingPrs.FirstOrDefault()?.Role;

    if (chosenBattingRole is null)
        return Results.BadRequest($"'{player.Name}' has no Batting Role assigned. Assign a Batting Role first.");

    int minPos = chosenBattingRole.MinPosition ?? 1;
    int maxPos = chosenBattingRole.MaxPosition ?? 11;

    if (dto.ReplaceTeamPlayerId is int replaceId)
    {
        var victim = team.TeamPlayers.FirstOrDefault(tp => tp.Id == replaceId);
        if (victim is null) return Results.NotFound("Player to replace not found in team.");
        int? freedPos = victim.Position;
        var victimName = victim.Player.Name;
        db.TeamPlayers.Remove(victim);
        await db.SaveChangesAsync();

        db.TeamPlayers.Add(new TeamPlayer
        {
            SelectionTeamId = teamId,
            PlayerId = player.Id,
            RoleId = dto.RoleId ?? chosenBattingRole.Id,
            BattingRoleId = chosenBattingRole.Id,
            Position = freedPos
        });
        await db.SaveChangesAsync();
        await LogScreen4Action(db, req, $"Assigned '{player.Name}' to team '{team.Name}' at #{freedPos} (replaced '{victimName}')");
        return Results.Ok();
    }

    var occupiedPositions = team.TeamPlayers.Where(tp => tp.Position != null).Select(tp => tp.Position!.Value).ToHashSet();
    int? openPos = Enumerable.Range(minPos, maxPos - minPos + 1).Cast<int?>().FirstOrDefault(pos => !occupiedPositions.Contains(pos!.Value));

    if (openPos is null)
    {
        var occupants = team.TeamPlayers
            .Where(tp => tp.Position >= minPos && tp.Position <= maxPos)
            .OrderBy(tp => tp.Position)
            .Select(tp => new
            {
                TeamPlayerId = tp.Id,
                tp.Position,
                PlayerName = tp.Player.Name,
                RoleName = tp.BattingRole?.Name ?? tp.Role?.Name ?? "Player"
            })
            .ToList();

        return Results.Conflict(new
        {
            minPosition = minPos,
            maxPosition = maxPos,
            battingRoleName = chosenBattingRole.Name,
            occupants
        });
    }

    db.TeamPlayers.Add(new TeamPlayer
    {
        SelectionTeamId = teamId,
        PlayerId = player.Id,
        RoleId = dto.RoleId ?? chosenBattingRole.Id,
        BattingRoleId = chosenBattingRole.Id,
        Position = openPos
    });
    await db.SaveChangesAsync();
    await LogScreen4Action(db, req, $"Assigned '{player.Name}' to team '{team.Name}' at #{openPos}");
    return Results.Ok();
});
app.MapPut("/api/teams/{teamId:int}/move-player", async (int teamId, MoveTeamPlayerDto dto, AppDbContext db, HttpRequest req) =>
{
    if (dto.TargetPosition < 1 || dto.TargetPosition > 11)
        return Results.BadRequest("Position must be between 1 and 11.");

    var team = await db.SelectionTeams
        .Include(t => t.Selection)
        .Include(t => t.TeamPlayers)
            .ThenInclude(tp => tp.Player)
                .ThenInclude(p => p.PlayerRoles)
                    .ThenInclude(pr => pr.Role)
                        .ThenInclude(r => r.Attributes)
        .Include(t => t.TeamPlayers)
            .ThenInclude(tp => tp.Player)
                .ThenInclude(p => p.PlayerRoles)
                    .ThenInclude(pr => pr.Role)
                        .ThenInclude(r => r.LinkedRoles)
        .Include(t => t.TeamPlayers)
            .ThenInclude(tp => tp.Player)
                .ThenInclude(p => p.PlayerRoles)
                    .ThenInclude(pr => pr.Ratings)
        .FirstOrDefaultAsync(t => t.Id == teamId);

    if (team is null) return Results.NotFound("Team not found.");

    var draggedTp = team.TeamPlayers.FirstOrDefault(tp => tp.Id == dto.TeamPlayerId);
    if (draggedTp is null) return Results.NotFound("Player not found in this team.");

    int oldPos = draggedTp.Position ?? 0;
    int newPos = dto.TargetPosition;
    if (oldPos == newPos) return Results.Ok();

    var allBattingRoles = await db.Roles
        .Include(r => r.Attributes)
        .Include(r => r.LinkedRoles)
        .Where(r => r.IsBattingRole)
        .ToListAsync();

    int CalcPlayerRolePts(Player p, int roleId)
    {
        var pr = p.PlayerRoles.FirstOrDefault(x => x.RoleId == roleId);
        if (pr is null) return 0;
        var baseSum = pr.Role.Attributes.Sum(a => pr.Ratings.FirstOrDefault(rt => rt.RoleAttributeId == a.Id)?.Score ?? 0);
        var linkedSum = pr.Role.LinkedRoles.Sum(lnk =>
        {
            var linkedPr = p.PlayerRoles.FirstOrDefault(x => x.RoleId == lnk.TargetRoleId);
            return linkedPr is null ? 0 : linkedPr.Role.Attributes.Sum(a => linkedPr.Ratings.FirstOrDefault(rt => rt.RoleAttributeId == a.Id)?.Score ?? 0);
        });
        return baseSum + linkedSum;
    }
    string? ResolveAndApplyBattingRole(TeamPlayer tp, int targetPos)
    {
        var validRoles = allBattingRoles
            .Where(r => (r.MinPosition ?? 1) <= targetPos && targetPos <= (r.MaxPosition ?? 11))
            .ToList();

        if (validRoles.Count == 0)
            return $"No Batting Role is defined for position #{targetPos}. Cannot drop player here.";

        var validRoleIds = validRoles.Select(r => r.Id).ToHashSet();
        var existingMatchingPrs = tp.Player.PlayerRoles.Where(pr => validRoleIds.Contains(pr.RoleId)).ToList();

        Role chosenRole;
        if (existingMatchingPrs.Count > 0)
        {
            var currentStillValid = existingMatchingPrs.FirstOrDefault(pr => pr.RoleId == tp.BattingRoleId);
            chosenRole = currentStillValid is not null
                ? currentStillValid.Role
                : existingMatchingPrs.OrderByDescending(pr => CalcPlayerRolePts(tp.Player, pr.RoleId)).First().Role;
        }
        else
        {
            chosenRole = validRoles.OrderBy(r => r.Id).First();
            var newPr = new PlayerRole
            {
                PlayerId = tp.PlayerId,
                RoleId = chosenRole.Id,
                Role = chosenRole,
                Ratings = chosenRole.Attributes.Select(attr => new PlayerAttributeRating
                {
                    RoleAttributeId = attr.Id,
                    Score = 0
                }).ToList()
            };
            tp.Player.PlayerRoles.Add(newPr);
            db.PlayerRoles.Add(newPr);
        }

        if (tp.RoleId == null || tp.RoleId == tp.BattingRoleId)
            tp.RoleId = chosenRole.Id;

        tp.BattingRoleId = chosenRole.Id;
        tp.Position = targetPos;
        return null;
    }

    var occupantTp = team.TeamPlayers.FirstOrDefault(tp => tp.Id != draggedTp.Id && tp.Position == newPos);

    var err1 = ResolveAndApplyBattingRole(draggedTp, newPos);
    if (err1 is not null) return Results.BadRequest(err1);

    if (occupantTp is not null)
    {
        if (oldPos < 1 || oldPos > 11)
            return Results.BadRequest("Cannot swap because the dragged player has no valid starting position.");

        var err2 = ResolveAndApplyBattingRole(occupantTp, oldPos);
        if (err2 is not null) return Results.BadRequest(err2);
    }

    await db.SaveChangesAsync();
    await LogScreen4Action(db, req, $"Moved '{draggedTp.Player.Name}' to #{newPos} in team '{team.Name}'");
    return Results.Ok();
});
// --- ADMIN & USER AUTH ENDPOINTS ---

app.MapPost("/api/admin/login", async (AdminLoginDto dto, AppDbContext db) =>
{
    if (!string.Equals(dto.Username?.Trim(), "admin", StringComparison.OrdinalIgnoreCase))
        return Results.Unauthorized();

    var admin = await db.AdminSettings.FindAsync(1);
    var currentPass = admin?.Password ?? "admin";
    if (dto.Password != currentPass)
        return Results.Unauthorized();

    return Results.Ok(new { username = "admin" });
});

app.MapPut("/api/admin/password", async (AdminResetPasswordDto dto, AppDbContext db) =>
{
    if (string.IsNullOrWhiteSpace(dto.NewPassword))
        return Results.BadRequest("New password cannot be empty.");

    var admin = await db.AdminSettings.FindAsync(1);
    if (admin is null)
    {
        admin = new AdminSetting { Id = 1, Password = dto.NewPassword.Trim() };
        db.AdminSettings.Add(admin);
    }
    else
    {
        admin.Password = dto.NewPassword.Trim();
    }

    await db.SaveChangesAsync();
    return Results.Ok();
});

app.MapGet("/api/admin/users", async (AppDbContext db) =>
{
    var users = await db.AppUsers
        .OrderByDescending(u => u.CreatedAt)
        .Select(u => new
        {
            u.Token,
            u.Username,
            u.IsRegistered,
            u.IsActive,
            u.IsAdmin,
            u.CreatedAt
        })
        .ToListAsync();
    return Results.Ok(users);
});

app.MapPost("/api/admin/tokens", async (AppDbContext db) =>
{
    var existingTokens = (await db.AppUsers.Select(u => u.Token).ToListAsync()).ToHashSet();
    string token;
    int attempts = 0;
    do
    {
        token = Random.Shared.Next(100000, 1000000).ToString();
        attempts++;
        if (attempts > 5000)
            return Results.Problem("Unable to generate a unique 6-digit token.");
    }
    while (existingTokens.Contains(token));

    var user = new AppUser
    {
        Token = token,
        IsRegistered = false,
        IsActive = true,
        IsAdmin = false,
        CreatedAt = DateTime.UtcNow
    };
    db.AppUsers.Add(user);
    await db.SaveChangesAsync();

    return Results.Created("/api/admin/users/" + token, new { user.Token, user.IsRegistered, user.IsActive, user.IsAdmin, user.CreatedAt });
});

app.MapPut("/api/admin/users/{token}/admin-role", async (string token, UpdateUserAdminDto dto, AppDbContext db) =>
{
    var user = await db.AppUsers.FindAsync(token);
    if (user is null) return Results.NotFound("User not found.");
    user.IsAdmin = dto.IsAdmin;
    await db.SaveChangesAsync();
    return Results.NoContent();
});

app.MapPut("/api/admin/users/{token}/status", async (string token, UpdateUserStatusDto dto, AppDbContext db) =>
{
    var user = await db.AppUsers.FindAsync(token);
    if (user is null) return Results.NotFound("User/token not found.");
    user.IsActive = dto.IsActive;
    await db.SaveChangesAsync();
    return Results.NoContent();
});

app.MapDelete("/api/admin/users/{token}", async (string token, AppDbContext db) =>
{
    var user = await db.AppUsers.FindAsync(token);
    if (user is null) return Results.NotFound("User/token not found.");
    db.AppUsers.Remove(user);
    await db.SaveChangesAsync();
    return Results.NoContent();
});
app.MapPost("/api/users/register", async (RegisterUserDto dto, AppDbContext db) =>
{
    var cleanToken = dto.Token?.Trim() ?? "";
    var cleanUser = dto.Username?.Trim() ?? "";
    var cleanPass = dto.Password ?? "";

    if (cleanToken.Length != 6 || string.IsNullOrWhiteSpace(cleanUser) || string.IsNullOrWhiteSpace(cleanPass))
        return Results.BadRequest("6-digit token, username, and password are all required.");

    var user = await db.AppUsers.FindAsync(cleanToken);
    if (user is null) return Results.BadRequest("Invalid token. Please request a valid 6-digit token from Admin.");
    if (!user.IsActive) return Results.BadRequest("This token has been deactivated by Admin.");
    if (user.IsRegistered) return Results.BadRequest("This token has already been used to register an account.");

    var usernameExists = await db.AppUsers.AnyAsync(u => u.Token != cleanToken && u.Username != null && u.Username.ToLower() == cleanUser.ToLower());
    if (usernameExists) return Results.BadRequest("Username is already taken.");

    user.Username = cleanUser;
    user.Password = cleanPass;
    user.IsRegistered = true;

    await db.SaveChangesAsync();
    return Results.Ok(new { user.Token, user.Username, user.IsAdmin });
});

app.MapPost("/api/users/login", async (UserLoginDto dto, AppDbContext db) =>
{
    var cleanUser = dto.Username?.Trim() ?? "";
    var cleanPass = dto.Password ?? "";

    var user = await db.AppUsers
        .FirstOrDefaultAsync(u => u.IsRegistered && u.Username != null && u.Username.ToLower() == cleanUser.ToLower());

    if (user is null || user.Password != cleanPass)
        return Results.BadRequest("Invalid username or password.");
    if (!user.IsActive)
        return Results.BadRequest("Your account is inactive. Please contact Admin.");

    return Results.Ok(new { user.Token, user.Username, user.IsAdmin });
});

app.MapGet("/api/admin/logs", async (AppDbContext db) =>
{
    var logs = await db.SelectionLogs
        .OrderByDescending(l => l.CreatedAt)
        .ToListAsync();

    var grouped = logs
        .GroupBy(l => l.CreatedAt.ToString("yyyy-MM-dd"))
        .Select(g => new
        {
            Date = g.Key,
            Items = g.Select(x => new
            {
                x.Id,
                x.Username,
                x.ActionText,
                x.CreatedAt
            }).ToList()
        })
        .ToList();

    return Results.Ok(grouped);
});

app.MapDelete("/api/admin/logs/{date}", async (string date, AppDbContext db) =>
{
    if (!DateOnly.TryParse(date, out var parsedDate))
        return Results.BadRequest("Invalid date format (expected yyyy-MM-dd).");

    var start = parsedDate.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
    var end = start.AddDays(1);

    var toDelete = await db.SelectionLogs
        .Where(l => l.CreatedAt >= start && l.CreatedAt < end)
        .ToListAsync();

    db.SelectionLogs.RemoveRange(toDelete);
    await db.SaveChangesAsync();
    return Results.NoContent();
});

app.Run();

public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<Role> Roles => Set<Role>();
    public DbSet<RoleAttribute> RoleAttributes => Set<RoleAttribute>();
    public DbSet<RoleLink> RoleLinks => Set<RoleLink>();
    public DbSet<Player> Players => Set<Player>();
    public DbSet<PlayerRole> PlayerRoles => Set<PlayerRole>();
    public DbSet<PlayerAttributeRating> PlayerAttributeRatings => Set<PlayerAttributeRating>();
    public DbSet<Selection> Selections => Set<Selection>();
    public DbSet<SelectionTeam> SelectionTeams => Set<SelectionTeam>();
    public DbSet<TeamPlayer> TeamPlayers => Set<TeamPlayer>();
    public DbSet<TeamPlayerSelectionRating> TeamPlayerSelectionRatings => Set<TeamPlayerSelectionRating>();
    public DbSet<AdminSetting> AdminSettings => Set<AdminSetting>();
    public DbSet<AppUser> AppUsers => Set<AppUser>();
    public DbSet<UserPlayerAttributeRating> UserPlayerAttributeRatings => Set<UserPlayerAttributeRating>();
    public DbSet<SelectionLog> SelectionLogs => Set<SelectionLog>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<TeamPlayer>()
            .Property(tp => tp.SelectionTeamId)
            .HasColumnName("TeamId");

        modelBuilder.Entity<RoleLink>()
            .HasOne<Role>()
            .WithMany(r => r.LinkedRoles)
            .HasForeignKey(rl => rl.SourceRoleId)
            .OnDelete(DeleteBehavior.Cascade);

        modelBuilder.Entity<RoleLink>()
            .HasOne(rl => rl.TargetRole)
            .WithMany()
            .HasForeignKey(rl => rl.TargetRoleId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

public class Role
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public bool IsBattingRole { get; set; }
    public int? MinPosition { get; set; }
    public int? MaxPosition { get; set; }
    public bool HiddenFromSelection { get; set; }
    public int DisplayOrder { get; set; }
    public List<RoleAttribute> Attributes { get; set; } = [];
    public List<RoleLink> LinkedRoles { get; set; } = [];
    public bool IsBowlingRole { get; set; }
}

public class RoleAttribute
{
    public int Id { get; set; }
    public int RoleId { get; set; }
    public string Name { get; set; } = string.Empty;
}

public class RoleLink
{
    public int Id { get; set; }
    public int SourceRoleId { get; set; }
    public int TargetRoleId { get; set; }
    public Role TargetRole { get; set; } = null!;
}

public class Player
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public List<PlayerRole> PlayerRoles { get; set; } = [];
    public List<TeamPlayer> TeamAssignments { get; set; } = [];
}

public class PlayerRole
{
    public int Id { get; set; }
    public int PlayerId { get; set; }
    public int RoleId { get; set; }
    public Role Role { get; set; } = null!;
    public int? ChoiceType { get; set; }
    public List<PlayerAttributeRating> Ratings { get; set; } = [];
}


public class PlayerAttributeRating
{
    public int Id { get; set; }
    public int PlayerRoleId { get; set; }
    public int RoleAttributeId { get; set; }
    public int Score { get; set; }
}

public class Selection
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
    public List<SelectionTeam> Teams { get; set; } = [];
}

public class SelectionTeam
{
    public int Id { get; set; }
    public int SelectionId { get; set; }
    public Selection Selection { get; set; } = null!;
    public string Name { get; set; } = string.Empty;
    public List<TeamPlayer> TeamPlayers { get; set; } = [];
}

public class TeamPlayer
{
    public int Id { get; set; }
    public int SelectionTeamId { get; set; }
    public SelectionTeam Team { get; set; } = null!;
    public int PlayerId { get; set; }
    public Player Player { get; set; } = null!;
    public int? RoleId { get; set; }
    public Role? Role { get; set; }
    public int? BattingRoleId { get; set; }
    public Role? BattingRole { get; set; }
    public int? Position { get; set; }
    public int Performance { get; set; }
    public List<TeamPlayerSelectionRating> SelectionRatings { get; set; } = [];
}

public class TeamPlayerSelectionRating
{
    public int Id { get; set; }
    public int TeamPlayerId { get; set; }
    public int RoleAttributeId { get; set; }
    public int Score { get; set; }
}
public class AdminSetting
{
    public int Id { get; set; }
    public string Password { get; set; } = "admin";
}

public class AppUser
{
    [System.ComponentModel.DataAnnotations.Key]
    public string Token { get; set; } = string.Empty;
    public string? Username { get; set; }
    public string? Password { get; set; }
    public bool IsRegistered { get; set; }
    public bool IsActive { get; set; } = true;
    public bool IsAdmin { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class UserPlayerAttributeRating
{
    public int Id { get; set; }
    public string UserToken { get; set; } = string.Empty;
    public int PlayerRoleId { get; set; }
    public int RoleAttributeId { get; set; }
    public int Score { get; set; }
}

public class SelectionLog
{
    public int Id { get; set; }
    public string Username { get; set; } = string.Empty;
    public string ActionText { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
public record CreateRoleDto(string Name, List<string> Attributes, bool IsBattingRole = false, bool IsBowlingRole = false, int? MinPosition = null, int? MaxPosition = null, bool HiddenFromSelection = false, int DisplayOrder = 0);
public record UpdatePlayerRoleChoiceDto(int? ChoiceType);
public record CreateAttributeDto(string Name);
public record CreateRoleLinkDto(int TargetRoleId);
public record CreatePlayerDto(string Name);
public record AssignRoleDto(int RoleId, List<AttributeRatingInputDto>? Ratings = null);
public record AttributeRatingInputDto(int AttributeId, int Score);
public record CreateSelectionDto(string Name);
public record UpdateSelectionStatusDto(bool IsActive);
public record CopySelectionDto(string Name);
public record CreateTeamDto(string Name);
public record AssignTeamPlayerDto(int PlayerId, int? RoleId, int? ReplaceTeamPlayerId = null);
public record MoveTeamPlayerDto(int TeamPlayerId, int TargetPosition);
public record SaveSelectionRatingsDto(int Performance, List<AttributeRatingInputDto> Ratings);
public record AdminLoginDto(string Username, string Password);
public record AdminResetPasswordDto(string NewPassword);
public record UpdateUserStatusDto(bool IsActive);
public record UpdateUserAdminDto(bool IsAdmin);
public record RegisterUserDto(string Token, string Username, string Password);
public record UserLoginDto(string Username, string Password);
public record UpdateRoleOrderDto(int DisplayOrder);

