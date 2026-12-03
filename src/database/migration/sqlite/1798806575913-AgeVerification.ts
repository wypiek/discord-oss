import type { MigrationInterface, QueryRunner } from "typeorm";

const columns = [
    ["users", "age_restricted_until", "datetime"],
    ["user_violations", "wallet_age_underage", "boolean NOT NULL DEFAULT false"],
] as const;

const hasColumn = async (queryRunner: QueryRunner, table: string, column: string) =>
    ((await queryRunner.query(`PRAGMA table_info("${table}")`)) as { name: string }[]).some(({ name }) => name === column);

export class AgeVerification1798806575913 implements MigrationInterface {
    name = "AgeVerification1798806575913";

    async up(queryRunner: QueryRunner) {
        for (const [table, column, definition] of columns) {
            if (!(await hasColumn(queryRunner, table, column))) await queryRunner.query(`ALTER TABLE "${table}" ADD COLUMN "${column}" ${definition}`);
        }
    }

    async down(queryRunner: QueryRunner) {
        for (const [table, column] of columns) {
            if (await hasColumn(queryRunner, table, column)) await queryRunner.query(`ALTER TABLE "${table}" DROP COLUMN "${column}"`);
        }
    }
}
