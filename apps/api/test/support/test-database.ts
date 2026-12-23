// Test database layout: TEST_DATABASE_URL names a template database that holds the migrated
// schema. Each vitest worker gets its own copy, `<template>_w<poolId>`, so parallel workers
// never share rows.
import { databaseName, withDatabaseName } from "../../scripts/db-admin.ts";

export function templateDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is not set. Copy .env.example to .env at the repo root.");
  return url;
}

export const workerDatabasePrefix = (templateUrl: string) => `${databaseName(templateUrl)}_w`;

export function workerDatabaseUrl(templateUrl: string, poolId: string): string {
  return withDatabaseName(templateUrl, `${workerDatabasePrefix(templateUrl)}${poolId}`);
}
