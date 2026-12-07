-- CreateTable
CREATE TABLE "egg_crepe_flip_bests" (
    "player_id" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "dishes" INTEGER NOT NULL,
    "input" TEXT NOT NULL,
    "achieved_at" DATETIME NOT NULL,

    PRIMARY KEY ("player_id", "period"),
    CONSTRAINT "egg_crepe_flip_bests_player_id_fkey" FOREIGN KEY ("player_id") REFERENCES "players" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "egg_crepe_flip_bests_period_score_dishes_idx" ON "egg_crepe_flip_bests"("period", "score" DESC, "dishes");

