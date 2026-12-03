import type { MigrationInterface, QueryRunner } from "typeorm";

export class AgeVerification1798806575913 implements MigrationInterface {
    name = "AgeVerification1798806575913";

    async up(queryRunner: QueryRunner) {
        await queryRunner.query('ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "age_restricted_until" timestamptz');
        await queryRunner.query('ALTER TABLE "user_violations" ADD COLUMN IF NOT EXISTS "wallet_age_underage" boolean NOT NULL DEFAULT false');
    }

    async down(queryRunner: QueryRunner) {
        await queryRunner.query('ALTER TABLE "user_violations" DROP COLUMN IF EXISTS "wallet_age_underage"');
        await queryRunner.query('ALTER TABLE "users" DROP COLUMN IF EXISTS "age_restricted_until"');
    }
}
