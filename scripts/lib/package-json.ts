import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const packageJsonSchema = z.object({
  name: z.string().optional(),
  exports: z.union([z.string(), z.record(z.string(), z.string())]).optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
  bin: z.union([z.string(), z.record(z.string(), z.string())]).optional(),
});

type PackageJson = z.infer<typeof packageJsonSchema>;

export function readPackageJsonFile(file: string): PackageJson {
  return packageJsonSchema.parse(JSON.parse(readFileSync(file, "utf8")));
}

export function readPackageJson(dir: string): PackageJson {
  return readPackageJsonFile(join(dir, "package.json"));
}
