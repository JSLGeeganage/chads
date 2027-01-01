using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

var rawConnectionString = Environment.GetEnvironmentVariable("DATABASE_URL")
    ?? "Host=localhost;Port=5432;Database=appdb;Username=postgres;Password=postgres";

var npgsqlConnectionString = BuildNpgsqlConnectionString(rawConnectionString);

builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(npgsqlConnectionString));

var allowedOrigins = (Environment.GetEnvironmentVariable("ALLOWED_ORIGINS") ?? "http://localhost:5173")
    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
    .Select(o => o.TrimEnd('/'))
    .ToArray();

builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
        policy.WithOrigins(allowedOrigins)
              .AllowAnyHeader()
              .AllowAnyMethod());
});

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    db.Database.EnsureCreated();
    db.Database.ExecuteSqlRaw("""
        CREATE TABLE IF NOT EXISTS "Roles" (
            "Id" SERIAL PRIMARY KEY,
            "Name" TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS "RoleLinks" (
    "Id" SERIAL PRIMARY KEY,
    "SourceRoleId" INT NOT NULL REFERENCES "Roles"("Id") ON DELETE CASCADE,
    "TargetRoleId" INT NOT NULL REFERENCES "Roles"("Id") ON DELETE CASCADE,
    UNIQUE ("SourceRoleId", "TargetRoleId"));
        CREATE TABLE IF NOT EXISTS "RoleAttributes" (
            "Id" SERIAL PRIMARY KEY,
            "Name" TEXT NOT NULL,
            "RoleId" INT NOT NULL REFERENCES "Roles"("Id") ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS "Players" (
            "Id" SERIAL PRIMARY KEY,
            "Name" TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS "PlayerRoles" (
            "Id" SERIAL PRIMARY KEY,
            "PlayerId" INT NOT NULL REFERENCES "Players"("Id") ON DELETE CASCADE,
            "RoleId" INT NOT NULL REFERENCES "Roles"("Id") ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS "PlayerAttributeRatings" (
            "Id" SERIAL PRIMARY KEY,
            "PlayerRoleId" INT NOT NULL REFERENCES "PlayerRoles"("Id") ON DELETE CASCADE,
            "RoleAttributeId" INT NOT NULL REFERENCES "RoleAttributes"("Id") ON DELETE CASCADE,
            "Score" INT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS "RatingSnapshots" (
            "Id" SERIAL PRIMARY KEY,
            "PlayerRoleId" INT NOT NULL REFERENCES "PlayerRoles"("Id") ON DELETE CASCADE,
            "ChangedAt" TIMESTAMPTZ NOT NULL
        );
        CREATE TABLE IF NOT EXISTS "RatingSnapshotItems" (
            "Id" SERIAL PRIMARY KEY,
            "RatingSnapshotId" INT NOT NULL REFERENCES "RatingSnapshots"("Id") ON DELETE CASCADE,
            "AttributeName" TEXT NOT NULL,
            "Score" INT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS "Selections" (
            "Id" SERIAL PRIMARY KEY,
            "Name" TEXT NOT NULL,
            "IsActive" BOOLEAN NOT NULL DEFAULT TRUE
        );
        CREATE TABLE IF NOT EXISTS "SelectionTeams" (
            "Id" SERIAL PRIMARY KEY,
            "SelectionId" INT NOT NULL REFERENCES "Selections"("Id") ON DELETE CASCADE,
            "Name" TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS "TeamPlayers" (
            "Id" SERIAL PRIMARY KEY,
            "TeamId" INT NOT NULL REFERENCES "SelectionTeams"("Id") ON DELETE CASCADE,
            "PlayerId" INT NOT NULL REFERENCES "Players"("Id") ON DELETE CASCADE,
            "Performance" INT NOT NULL DEFAULT 5,
            UNIQUE ("TeamId", "PlayerId")
        );
        ALTER TABLE "Roles" ADD COLUMN IF NOT EXISTS "LinkedRoleId" INT NULL REFERENCES "Roles"("Id") ON DELETE SET NULL;
        ALTER TABLE "TeamPlayers" ADD COLUMN IF NOT EXISTS "RoleId" INT NULL REFERENCES "Roles"("Id") ON DELETE SET NULL;
        ALTER TABLE "Roles" ADD COLUMN IF NOT EXISTS "IsBattingRole" BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE "Roles" ADD COLUMN IF NOT EXISTS "MinPosition" INT NULL;
        ALTER TABLE "Roles" ADD COLUMN IF NOT EXISTS "MaxPosition" INT NULL;
        ALTER TABLE "TeamPlayers" ADD COLUMN IF NOT EXISTS "Position" INT NULL;
        ALTER TABLE "TeamPlayers" ALTER COLUMN "Performance" SET DEFAULT 0;
        ALTER TABLE "TeamPlayers" ADD COLUMN IF NOT EXISTS "BattingRoleId" INT NULL REFERENCES "Roles"("Id") ON DELETE SET NULL;ALTER TABLE "Roles" ADD COLUMN IF NOT EXISTS "HiddenFromSelection" BOOLEAN NOT NULL DEFAULT FALSE;
        CREATE TABLE IF NOT EXISTS "SelectionPlayerRatings" (
    "Id" SERIAL PRIMARY KEY,
    "TeamPlayerId" INT NOT NULL REFERENCES "TeamPlayers"("Id") ON DELETE CASCADE,
    "RoleAttributeId" INT NOT NULL REFERENCES "RoleAttributes"("Id") ON DELETE CASCADE,
    "Score" INT NOT NULL DEFAULT 0,
    UNIQUE ("TeamPlayerId", "RoleAttributeId"));
    ALTER TABLE "Roles" ADD COLUMN IF NOT EXISTS "DisplayOrder" INT NOT NULL DEFAULT 0;        CREATE TABLE IF NOT EXISTS "AdminSettings" (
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
            "CreatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );


    """);
    
}

app.UseCors();

app.MapGet("/api/health", () => Results.Ok(new { status = "healthy", runtime = ".NET 10" }));

// ================= ROLES & ATTRIBUTES =================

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

app.MapPost("/api/roles/{id:int}/links", async (int id, AddRoleLinkDto dto, AppDbContext db) =>
{
    if (id == dto.TargetRoleId)
        return Results.BadRequest("A role cannot link to itself.");

    var sourceExists = await db.Roles.AnyAsync(r => r.Id == id);
    var targetExists = await db.Roles.AnyAsync(r => r.Id == dto.TargetRoleId);
    if (!sourceExists || !targetExists) return Results.NotFound();

    var alreadyLinked = await db.RoleLinks.AnyAsync(rl => rl.SourceRoleId == id && rl.TargetRoleId == dto.TargetRoleId);
    if (alreadyLinked) return Results.BadRequest("Role is already linked.");

    var link = new RoleLink { SourceRoleId = id, TargetRoleId = dto.TargetRoleId };
    db.RoleLinks.Add(link);
    await db.SaveChangesAsync();
    return Results.Created("/api/roles/" + id + "/links/" + link.Id, new { link.Id });
});

app.MapDelete("/api/role-links/{linkId:int}", async (int linkId, AppDbContext db) =>
{
    var link = await db.RoleLinks.FindAsync(linkId);
    if (link is null) return Results.NotFound();
    db.RoleLinks.Remove(link);
    await db.SaveChangesAsync();
    return Results.NoContent();
});

app.MapPost("/api/roles/{roleId:int}/attributes", async (int roleId, AddAttributeDto dto, AppDbContext db) =>
{
    var role = await db.Roles.FindAsync(roleId);
    if (role is null) return Results.NotFound();
    if (string.IsNullOrWhiteSpace(dto.Name)) return Results.BadRequest("Attribute name required.");

    var attr = new RoleAttribute { Name = dto.Name.Trim(), RoleId = roleId };
    db.RoleAttributes.Add(attr);
    await db.SaveChangesAsync();
    return Results.Created("/api/roles/" + roleId + "/attributes/" + attr.Id, new { attr.Id, attr.Name });
});

app.MapDelete("/api/roles/{id:int}", async (int id, AppDbContext db) =>
{
    var role = await db.Roles.FindAsync(id);
    if (role is null) return Results.NotFound();
    db.Roles.Remove(role);
    await db.SaveChangesAsync();
    return Results.NoContent();
});
// ================= PLAYERS, RATINGS & HISTORY =================

app.MapGet("/api/players", async (AppDbContext db) =>
{
    var rawPlayers = await db.Players
        .Include(p => p.PlayerRoles)
            .ThenInclude(pr => pr.Role)
                .ThenInclude(r => r.Attributes)
        .Include(p => p.PlayerRoles)
            .ThenInclude(pr => pr.Ratings)
        .Include(p => p.PlayerRoles)
            .ThenInclude(pr => pr.Snapshots)
                .ThenInclude(s => s.Items)
        .Include(p => p.TeamAssignments)
            .ThenInclude(tp => tp.Team)
                .ThenInclude(t => t.Selection)
        .Include(p => p.TeamAssignments)
            .ThenInclude(tp => tp.SelectionRatings)
        .OrderBy(p => p.Id)
        .ToListAsync();

    var result = rawPlayers.Select(p => new
    {
        p.Id,
        p.Name,
        TeamAssignments = p.TeamAssignments.Select(tp => new
        {
            TeamPlayerId = tp.Id,
            tp.TeamId,
            TeamName = tp.Team.Name,
            SelectionId = tp.Team.SelectionId,
            SelectionName = tp.Team.Selection.Name,
            SelectionIsActive = tp.Team.Selection.IsActive,
            tp.Performance,
            SelectionRatings = tp.SelectionRatings.Select(sr => new
            {
                sr.RoleAttributeId,
                sr.Score
            }).ToList()
        }).ToList(),

            Roles = p.PlayerRoles
            .OrderBy(pr => pr.Role.DisplayOrder)
            .ThenBy(pr => pr.Role.Id)
            .Select(pr => new
            {
                PlayerRoleId = pr.Id,
                pr.RoleId,
                RoleName = pr.Role.Name,
                DisplayOrder = pr.Role.DisplayOrder,
                Attributes = pr.Role.Attributes.Select(attr => new
                {
                    AttributeId = attr.Id,
                    AttributeName = attr.Name,
                    Score = pr.Ratings.FirstOrDefault(rt => rt.RoleAttributeId == attr.Id)?.Score ?? 0
                }).ToList(),
                History = pr.Snapshots
                    .OrderByDescending(s => s.ChangedAt)
                    .Select(s => new
                    {
                        s.Id,
                        s.ChangedAt,
                        Items = s.Items.Select(i => new { i.AttributeName, i.Score }).ToList()
                    }).ToList()
            }).ToList()
    }).ToList();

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

app.MapPost("/api/players/{playerId:int}/roles", async (int playerId, AssignPlayerRoleDto dto, AppDbContext db) =>
{
    var player = await db.Players.FindAsync(playerId);
    var role = await db.Roles.Include(r => r.Attributes).FirstOrDefaultAsync(r => r.Id == dto.RoleId);
    if (player is null || role is null) return Results.NotFound();

    var exists = await db.PlayerRoles.AnyAsync(pr => pr.PlayerId == playerId && pr.RoleId == dto.RoleId);
    if (exists) return Results.BadRequest("Role already assigned to this player.");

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
    return Results.Ok(new { playerRole.Id });
});

// ================= SELECTIONS & TEAMS =================

app.MapGet("/api/selections", async (AppDbContext db) =>
{
    var list = await db.Selections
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

    var result = list.Select(s => new
    {
        s.Id,
        s.Name,
        s.IsActive,
        Teams = s.Teams.OrderBy(t => t.Id).Select(t => new
        {
            t.Id,
            t.Name,
            Players = t.TeamPlayers
                .OrderBy(tp => tp.Position ?? 99)
                .ThenBy(tp => tp.Id)
                .Select(tp => new
                {
                    TeamPlayerId = tp.Id,
                    tp.PlayerId,
                    PlayerName = tp.Player.Name,
                    tp.BattingRoleId,
                    BattingRoleName = tp.BattingRole != null ? tp.BattingRole.Name : null,
                    tp.RoleId,
                    RoleName = tp.Role != null ? tp.Role.Name : null,
                    tp.Position,
                    tp.Performance,
                    SelectionRatings = tp.SelectionRatings.Select(sr => new
                    {
                        sr.RoleAttributeId,
                        sr.Score
                    }).ToList()
                }).ToList()
        }).ToList()
    }).ToList();

    return Results.Ok(result);
});

app.MapPost("/api/selections", async (CreateSelectionDto dto, AppDbContext db) =>
{
    if (string.IsNullOrWhiteSpace(dto.Name))
        return Results.BadRequest("Selection name is required.");

    var sel = new Selection { Name = dto.Name.Trim(), IsActive = true };
    db.Selections.Add(sel);
    await db.SaveChangesAsync();
    return Results.Created("/api/selections/" + sel.Id, new { sel.Id, sel.Name, sel.IsActive });
});

app.MapPut("/api/selections/{id:int}/status", async (int id, UpdateSelectionStatusDto dto, AppDbContext db) =>
{
    var sel = await db.Selections.FindAsync(id);
    if (sel is null) return Results.NotFound();
    sel.IsActive = dto.IsActive;
    await db.SaveChangesAsync();
    return Results.NoContent();
});

app.MapDelete("/api/selections/{id:int}", async (int id, AppDbContext db) =>
{
    var sel = await db.Selections.FindAsync(id);
    if (sel is null) return Results.NotFound();
    db.Selections.Remove(sel);
    await db.SaveChangesAsync();
    return Results.NoContent();
});

app.MapPost("/api/selections/{id:int}/copy", async (int id, CopySelectionDto dto, AppDbContext db) =>
{
    if (string.IsNullOrWhiteSpace(dto.Name))
        return Results.BadRequest("New selection name is required.");

    var source = await db.Selections
        .Include(s => s.Teams)
            .ThenInclude(t => t.TeamPlayers)
        .FirstOrDefaultAsync(s => s.Id == id);

    if (source is null) return Results.NotFound();

    var copy = new Selection
    {
        Name = dto.Name.Trim(),
        IsActive = true,
        Teams = source.Teams.OrderBy(t => t.Id).Select(t => new SelectionTeam
        {
            Name = t.Name,
            TeamPlayers = t.TeamPlayers.OrderBy(tp => tp.Position ?? 99).ThenBy(tp => tp.Id).Select(tp => new TeamPlayer
            {
                PlayerId = tp.PlayerId,
                BattingRoleId = tp.BattingRoleId,
                RoleId = tp.RoleId,
                Position = tp.Position,
                Performance = 0
            }).ToList()
        }).ToList()
    };

    db.Selections.Add(copy);
    await db.SaveChangesAsync();
    return Results.Created("/api/selections/" + copy.Id, new { copy.Id, copy.Name, copy.IsActive });
});

app.MapPost("/api/selections/{selectionId:int}/teams", async (int selectionId, CreateTeamDto dto, AppDbContext db) =>
{
    var sel = await db.Selections.FindAsync(selectionId);
    if (sel is null) return Results.NotFound();
    if (string.IsNullOrWhiteSpace(dto.Name)) return Results.BadRequest("Team name is required.");

    var team = new SelectionTeam { SelectionId = selectionId, Name = dto.Name.Trim() };
    db.SelectionTeams.Add(team);
    await db.SaveChangesAsync();
    return Results.Created("/api/teams/" + team.Id, new { team.Id, team.Name });
});

app.MapPut("/api/team-players/{teamPlayerId:int}/selection-ratings", async (int teamPlayerId, SaveSelectionPlayerRatingsDto dto, AppDbContext db) =>
{
    var tp = await db.TeamPlayers
        .Include(x => x.SelectionRatings)
        .FirstOrDefaultAsync(x => x.Id == teamPlayerId);

    if (tp is null) return Results.NotFound();

    tp.Performance = Math.Clamp(dto.Performance, 0, 10);

    foreach (var item in dto.Ratings)
    {
        var score = Math.Clamp(0, 0, 10);
        var existing = tp.SelectionRatings.FirstOrDefault(sr => sr.RoleAttributeId == item.AttributeId);
        if (existing is not null)
        {
            existing.Score = score;
        }
        else
        {
            tp.SelectionRatings.Add(new SelectionPlayerRating
            {
                RoleAttributeId = item.AttributeId,
                Score = score
            });
        }
    }

    await db.SaveChangesAsync();
    return Results.NoContent();
});

app.MapDelete("/api/teams/{teamId:int}", async (int teamId, AppDbContext db) =>
{
    var team = await db.SelectionTeams.FindAsync(teamId);
    if (team is null) return Results.NotFound();
    db.SelectionTeams.Remove(team);
    await db.SaveChangesAsync();
    return Results.NoContent();
});

app.MapPost("/api/teams/{teamId:int}/players", async (int teamId, AssignTeamPlayerDto dto, AppDbContext db) =>
{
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
        .Include(t => t.TeamPlayers)
            .ThenInclude(tp => tp.Player)
                .ThenInclude(p => p.TeamAssignments)
        .Include(t => t.TeamPlayers)
            .ThenInclude(tp => tp.Role)
        .FirstOrDefaultAsync(t => t.Id == teamId);

    if (team is null) return Results.NotFound("Team not found.");
    if (!team.Selection.IsActive) return Results.BadRequest("Cannot assign players to an inactive selection.");

    var alreadyInSelection = await db.TeamPlayers
        .AnyAsync(tp => tp.PlayerId == dto.PlayerId && tp.Team.SelectionId == team.SelectionId);

    if (alreadyInSelection)
        return Results.BadRequest("Player is already assigned to a team in this selection.");

    var player = await db.Players
        .Include(p => p.PlayerRoles)
            .ThenInclude(pr => pr.Role)
                .ThenInclude(r => r.Attributes)
        .Include(p => p.PlayerRoles)
            .ThenInclude(pr => pr.Role)
                .ThenInclude(r => r.LinkedRoles)
        .Include(p => p.PlayerRoles)
            .ThenInclude(pr => pr.Ratings)
        .Include(p => p.TeamAssignments)
        .FirstOrDefaultAsync(p => p.Id == dto.PlayerId);

    if (player is null) return Results.NotFound("Player not found.");

    var playerBattingRoles = player.PlayerRoles.Where(pr => pr.Role.IsBattingRole).ToList();
    if (playerBattingRoles.Count == 0)
        return Results.BadRequest("Player must have a Batting Role assigned before joining a team.");

    int CalcRolePoints(Player p, int? roleId)
    {
        if (!roleId.HasValue) return 0;
        var pr = p.PlayerRoles.FirstOrDefault(x => x.RoleId == roleId.Value);
        if (pr is null) return 0;

        var baseSum = pr.Role.Attributes.Sum(a => pr.Ratings.FirstOrDefault(rt => rt.RoleAttributeId == a.Id)?.Score ?? 5);
        var linkedSum = pr.Role.LinkedRoles.Sum(lnk =>
        {
            var linkedPr = p.PlayerRoles.FirstOrDefault(x => x.RoleId == lnk.TargetRoleId);
            return linkedPr is null ? 0 : linkedPr.Role.Attributes.Sum(a => linkedPr.Ratings.FirstOrDefault(rt => rt.RoleAttributeId == a.Id)?.Score ?? 5);
        });
        var perfBonus = p.TeamAssignments.Sum(ta => ta.Performance);
        return baseSum + linkedSum + perfBonus;
    }

    Role chosenBattingRole;
    var selectedTabPr = dto.RoleId.HasValue
        ? player.PlayerRoles.FirstOrDefault(pr => pr.RoleId == dto.RoleId.Value)
        : null;

    if (selectedTabPr is not null && selectedTabPr.Role.IsBattingRole)
    {
        chosenBattingRole = selectedTabPr.Role;
    }
    else
    {
        chosenBattingRole = playerBattingRoles
            .OrderByDescending(pr => CalcRolePoints(player, pr.RoleId))
            .First().Role;
    }

    int minPos = Math.Clamp(chosenBattingRole.MinPosition ?? 1, 1, 11);
    int maxPos = Math.Clamp(chosenBattingRole.MaxPosition ?? 11, 1, 11);
    if (minPos > maxPos) (minPos, maxPos) = (maxPos, minPos);

    TeamPlayer newlyAdded;

    if (dto.ReplaceTeamPlayerId.HasValue)
    {
        var toReplace = team.TeamPlayers.FirstOrDefault(tp => tp.Id == dto.ReplaceTeamPlayerId.Value);
        if (toReplace is null)
            return Results.BadRequest("Selected player to replace is no longer in this team.");

        int freedPosition = toReplace.Position ?? minPos;
        team.TeamPlayers.Remove(toReplace);
        db.TeamPlayers.Remove(toReplace);

        newlyAdded = new TeamPlayer
        {
            TeamId = teamId,
            PlayerId = dto.PlayerId,
            Player = player,
            BattingRoleId = chosenBattingRole.Id,
            RoleId = dto.RoleId ?? chosenBattingRole.Id,
            Position = freedPosition,
            Performance = 0
        };
        team.TeamPlayers.Add(newlyAdded);
    }
    else
    {
        if (team.TeamPlayers.Count >= 11)
            return Results.BadRequest("Team already has the maximum of 11 players.");

        var takenPositions = team.TeamPlayers
            .Where(tp => tp.Position.HasValue)
            .Select(tp => tp.Position!.Value)
            .ToHashSet();

        int? openSlot = null;
        for (int pos = minPos; pos <= maxPos; pos++)
        {
            if (!takenPositions.Contains(pos))
            {
                openSlot = pos;
                break;
            }
        }

        if (openSlot is null)
        {
            var occupants = team.TeamPlayers
                .Where(tp => tp.Position.HasValue && tp.Position.Value >= minPos && tp.Position.Value <= maxPos)
                .OrderBy(tp => tp.Position)
                .Select(tp => new
                {
                    TeamPlayerId = tp.Id,
                    tp.PlayerId,
                    PlayerName = tp.Player.Name,
                    Position = tp.Position!.Value,
                    RoleName = tp.Role != null ? tp.Role.Name : "Player"
                })
                .ToList();

            return Results.Conflict(new
            {
                message = $"All positions ({minPos}–{maxPos}) for {chosenBattingRole.Name} are taken.",
                battingRoleName = chosenBattingRole.Name,
                minPosition = minPos,
                maxPosition = maxPos,
                occupants
            });
        }

        newlyAdded = new TeamPlayer
        {
            TeamId = teamId,
            PlayerId = dto.PlayerId,
            Player = player,
            BattingRoleId = chosenBattingRole.Id,
            RoleId = dto.RoleId ?? chosenBattingRole.Id,
            Position = openSlot.Value,
            Performance = 0
        };
        team.TeamPlayers.Add(newlyAdded);
    }

    // Reorder all players in [minPos..maxPos] descending by their Batting Role points
    var playersInRange = team.TeamPlayers
        .Where(tp => tp.Position.HasValue && tp.Position.Value >= minPos && tp.Position.Value <= maxPos)
        .OrderByDescending(tp => CalcRolePoints(tp.Player, tp.BattingRoleId ?? tp.RoleId))
        .ThenBy(tp => tp.Position)
        .ToList();

    for (int i = 0; i < playersInRange.Count; i++)
    {
        playersInRange[i].Position = minPos + i;
    }

    await db.SaveChangesAsync();
    return Results.Ok(new { newlyAdded.Id, newlyAdded.Position });
});

app.MapPut("/api/team-players/{teamPlayerId:int}/performance", async (int teamPlayerId, UpdatePerformanceDto dto, AppDbContext db) =>
{
    var tp = await db.TeamPlayers.FindAsync(teamPlayerId);
    if (tp is null) return Results.NotFound();
    tp.Performance = Math.Clamp(dto.Performance, 1, 10);
    await db.SaveChangesAsync();
    return Results.NoContent();
});

app.MapDelete("/api/team-players/{teamPlayerId:int}", async (int teamPlayerId, AppDbContext db) =>
{
    var tp = await db.TeamPlayers.FindAsync(teamPlayerId);
    if (tp is null) return Results.NotFound();
    db.TeamPlayers.Remove(tp);
    await db.SaveChangesAsync();
    return Results.NoContent();
});

app.MapPut("/api/teams/{teamId:int}/move-player", async (int teamId, MoveTeamPlayerDto dto, AppDbContext db) =>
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
        .Include(t => t.TeamPlayers)
            .ThenInclude(tp => tp.Player)
                .ThenInclude(p => p.TeamAssignments)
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
        var baseSum = pr.Role.Attributes.Sum(a => pr.Ratings.FirstOrDefault(rt => rt.RoleAttributeId == a.Id)?.Score ?? 5);
        var linkedSum = pr.Role.LinkedRoles.Sum(lnk =>
        {
            var linkedPr = p.PlayerRoles.FirstOrDefault(x => x.RoleId == lnk.TargetRoleId);
            return linkedPr is null ? 0 : linkedPr.Role.Attributes.Sum(a => linkedPr.Ratings.FirstOrDefault(rt => rt.RoleAttributeId == a.Id)?.Score ?? 5);
        });
        return baseSum + linkedSum;
    }

    // Resolves the Batting Role for a player at targetPos; assigns it if missing; returns error message if no Batting Role exists for targetPos
    string? ResolveAndApplyBattingRole(TeamPlayer tp, int targetPos)
    {
        var validRoles = allBattingRoles
            .Where(r => (r.MinPosition ?? 1) <= targetPos && targetPos <= (r.MaxPosition ?? 11))
            .ToList();

        if (validRoles.Count == 0)
            return $"No Batting Role is defined for position #{targetPos}. Cannot drop player here.";

        var validRoleIds = validRoles.Select(r => r.Id).ToHashSet();
        var existingMatchingPrs = tp.Player.PlayerRoles
            .Where(pr => validRoleIds.Contains(pr.RoleId))
            .ToList();

        Role chosenRole;
        if (existingMatchingPrs.Count > 0)
        {
            // Keep current BattingRole if it fits targetPos; otherwise pick highest-point matching BattingRole the player already has
            var currentStillValid = existingMatchingPrs.FirstOrDefault(pr => pr.RoleId == tp.BattingRoleId);
            chosenRole = currentStillValid is not null
                ? currentStillValid.Role
                : existingMatchingPrs.OrderByDescending(pr => CalcPlayerRolePts(tp.Player, pr.RoleId)).First().Role;
        }
        else
        {
            // Player does not have a Batting Role for targetPos -> assign the defined Batting Role for that position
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

        // If player was originally selected via a Batting Role tab (RoleId == old BattingRoleId), keep RoleId synced too
        if (tp.RoleId == null || tp.RoleId == tp.BattingRoleId)
        {
            tp.RoleId = chosenRole.Id;
        }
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
    return Results.Ok();
});

app.MapPut("/api/player-roles/{playerRoleId:int}/ratings", async (int playerRoleId, List<AttributeScoreDto> ratings, AppDbContext db) =>
{
    var playerRole = await db.PlayerRoles
        .Include(pr => pr.Ratings)
        .Include(pr => pr.Role)
            .ThenInclude(r => r.Attributes)
        .FirstOrDefaultAsync(pr => pr.Id == playerRoleId);

    if (playerRole is null) return Results.NotFound();

    var snapshot = new RatingSnapshot
    {
        PlayerRoleId = playerRole.Id,
        ChangedAt = DateTime.UtcNow,
        Items = playerRole.Role.Attributes.Select(attr => new RatingSnapshotItem
        {
            AttributeName = attr.Name,
            Score = playerRole.Ratings.FirstOrDefault(r => r.RoleAttributeId == attr.Id)?.Score ?? 5
        }).ToList()
    };
    db.RatingSnapshots.Add(snapshot);

    foreach (var item in ratings)
    {
        var score = Math.Clamp(item.Score, 1, 10);
        var existing = playerRole.Ratings.FirstOrDefault(r => r.RoleAttributeId == item.AttributeId);
        if (existing is not null)
        {
            existing.Score = score;
        }
        else
        {
            playerRole.Ratings.Add(new PlayerAttributeRating
            {
                RoleAttributeId = item.AttributeId,
                Score = score
            });
        }
    }

    await db.SaveChangesAsync();
    return Results.NoContent();
});

app.MapDelete("/api/player-roles/{playerRoleId:int}", async (int playerRoleId, AppDbContext db) =>
{
    var pr = await db.PlayerRoles.FindAsync(playerRoleId);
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
        CreatedAt = DateTime.UtcNow
    };
    db.AppUsers.Add(user);
    await db.SaveChangesAsync();

    return Results.Created("/api/admin/users/" + token, new { user.Token, user.IsRegistered, user.IsActive, user.CreatedAt });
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
    if (user is null)
        return Results.BadRequest("Invalid token. Please request a valid 6-digit token from Admin.");

    if (!user.IsActive)
        return Results.BadRequest("This token has been deactivated by Admin.");

    if (user.IsRegistered)
        return Results.BadRequest("This token has already been used to register an account.");

    var usernameExists = await db.AppUsers.AnyAsync(u => u.Token != cleanToken && u.Username != null && u.Username.ToLower() == cleanUser.ToLower());
    if (usernameExists)
        return Results.BadRequest("Username is already taken. Choose another username.");

    user.Username = cleanUser;
    user.Password = cleanPass;
    user.IsRegistered = true;

    await db.SaveChangesAsync();
    return Results.Ok(new { user.Token, user.Username });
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

    return Results.Ok(new { user.Token, user.Username });
});


var port = Environment.GetEnvironmentVariable("PORT") ?? "8080";
app.Run("http://0.0.0:" + port);

static string BuildNpgsqlConnectionString(string input)
{
    if (!input.StartsWith("postgres://") && !input.StartsWith("postgresql://"))
        return input;

    var uri = new Uri(input);
    var userInfo = uri.UserInfo.Split(':');
    var port = uri.Port > 0 ? uri.Port : 5432;
    return $"Host={uri.Host};Port={port};Database={uri.AbsolutePath.TrimStart('/')};Username={userInfo[0]};Password={userInfo[1]};SSL Mode=Prefer;Trust Server Certificate=true";
}

// ================= ENTITIES & DTOs =================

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
}

public class RoleLink
{
    public int Id { get; set; }
    public int SourceRoleId { get; set; }
    public Role SourceRole { get; set; } = null!;
    public int TargetRoleId { get; set; }
    public Role TargetRole { get; set; } = null!;
}

public class RoleAttribute
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public int RoleId { get; set; }
    public Role Role { get; set; } = null!;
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
    public Player Player { get; set; } = null!;
    public int RoleId { get; set; }
    public Role Role { get; set; } = null!;
    public List<PlayerAttributeRating> Ratings { get; set; } = [];
    public List<RatingSnapshot> Snapshots { get; set; } = [];
}

public class PlayerAttributeRating
{
    public int Id { get; set; }
    public int PlayerRoleId { get; set; }
    public PlayerRole PlayerRole { get; set; } = null!;
    public int RoleAttributeId { get; set; }
    public RoleAttribute RoleAttribute { get; set; } = null!;
    public int Score { get; set; }
}

public class RatingSnapshot
{
    public int Id { get; set; }
    public int PlayerRoleId { get; set; }
    public PlayerRole PlayerRole { get; set; } = null!;
    public DateTime ChangedAt { get; set; }
    public List<RatingSnapshotItem> Items { get; set; } = [];
}

public class RatingSnapshotItem
{
    public int Id { get; set; }
    public int RatingSnapshotId { get; set; }
    public RatingSnapshot RatingSnapshot { get; set; } = null!;
    public string AttributeName { get; set; } = string.Empty;
    public int Score { get; set; }
}

public record AddAttributeDto(string Name);
public record CreatePlayerDto(string Name);
public record AttributeScoreDto(int AttributeId, int Score);
public record AssignPlayerRoleDto(int RoleId, List<AttributeScoreDto>? Ratings);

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
    public int TeamId { get; set; }
    public SelectionTeam Team { get; set; } = null!;
    public int PlayerId { get; set; }
    public Player Player { get; set; } = null!;
    public int? BattingRoleId { get; set; }
    public Role? BattingRole { get; set; }
    public int? RoleId { get; set; }
    public Role? Role { get; set; }
    public int? Position { get; set; }
    public int Performance { get; set; } = 0;
    public List<SelectionPlayerRating> SelectionRatings { get; set; } = [];
}

public class SelectionPlayerRating
{
    public int Id { get; set; }
    public int TeamPlayerId { get; set; }
    public TeamPlayer TeamPlayer { get; set; } = null!;
    public int RoleAttributeId { get; set; }
    public RoleAttribute RoleAttribute { get; set; } = null!;
    public int Score { get; set; }
}

public record CreateRoleDto(string Name, List<string> Attributes, bool IsBattingRole = false, int? MinPosition = null, int? MaxPosition = null, bool HiddenFromSelection = false, int DisplayOrder = 0);
public record SaveSelectionPlayerRatingsDto(int Performance, List<AttributeScoreDto> Ratings);

public record AssignTeamPlayerDto(int PlayerId, int? RoleId, int? ReplaceTeamPlayerId = null);
public record CreateSelectionDto(string Name);
public record UpdateSelectionStatusDto(bool IsActive);
public record CreateTeamDto(string Name);
public record UpdatePerformanceDto(int Performance);
public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<Role> Roles => Set<Role>();
    public DbSet<RoleAttribute> RoleAttributes => Set<RoleAttribute>();
    public DbSet<RoleLink> RoleLinks => Set<RoleLink>();
    public DbSet<Player> Players => Set<Player>();
    public DbSet<PlayerRole> PlayerRoles => Set<PlayerRole>();
    public DbSet<PlayerAttributeRating> PlayerAttributeRatings => Set<PlayerAttributeRating>();
    public DbSet<RatingSnapshot> RatingSnapshots => Set<RatingSnapshot>();
    public DbSet<RatingSnapshotItem> RatingSnapshotItems => Set<RatingSnapshotItem>();
    public DbSet<Selection> Selections => Set<Selection>();
    public DbSet<SelectionTeam> SelectionTeams => Set<SelectionTeam>();
    public DbSet<TeamPlayer> TeamPlayers => Set<TeamPlayer>();
    public DbSet<SelectionPlayerRating> SelectionPlayerRatings => Set<SelectionPlayerRating>();
    public DbSet<AdminSetting> AdminSettings => Set<AdminSetting>();
    public DbSet<AppUser> AppUsers => Set<AppUser>();


    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<RoleLink>()
            .HasOne(rl => rl.SourceRole)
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

public record AddRoleLinkDto(int TargetRoleId);
public record CopySelectionDto(string Name);
public record MoveTeamPlayerDto(int TeamPlayerId, int TargetPosition);
public record UpdateRoleOrderDto(int DisplayOrder);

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
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public record AdminLoginDto(string Username, string Password);
public record AdminResetPasswordDto(string NewPassword);
public record UpdateUserStatusDto(bool IsActive);
public record RegisterUserDto(string Token, string Username, string Password);
public record UserLoginDto(string Username, string Password);
