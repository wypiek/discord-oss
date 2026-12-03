import type { MigrationInterface, QueryRunner } from "typeorm";

const hasColumn = async (queryRunner: QueryRunner) =>
    ((await queryRunner.query('PRAGMA table_info("channels")')) as { name: string }[]).some((column) => column.name === "application_id");

export class AppChannels1798806573256 implements MigrationInterface {
    name = "AppChannels1798806573256";

    async up(queryRunner: QueryRunner) {
        if (!(await hasColumn(queryRunner))) await queryRunner.query('ALTER TABLE "channels" ADD COLUMN "application_id" int8 REFERENCES "applications"("id") ON DELETE SET NULL');
    }

    async down(queryRunner: QueryRunner) {
        if (await hasColumn(queryRunner)) await queryRunner.query('ALTER TABLE "channels" DROP COLUMN "application_id"');
    }
}
