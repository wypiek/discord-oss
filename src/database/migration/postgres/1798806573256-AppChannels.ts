import type { MigrationInterface, QueryRunner } from "typeorm";

export class AppChannels1798806573256 implements MigrationInterface {
    name = "AppChannels1798806573256";

    async up(queryRunner: QueryRunner) {
        await queryRunner.query('ALTER TABLE "channels" ADD COLUMN IF NOT EXISTS "application_id" bigint REFERENCES "applications"("id") ON DELETE SET NULL');
    }

    async down(queryRunner: QueryRunner) {
        await queryRunner.query('ALTER TABLE "channels" DROP COLUMN IF EXISTS "application_id"');
    }
}
