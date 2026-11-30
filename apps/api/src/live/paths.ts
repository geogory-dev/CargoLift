import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

export function repoRoot(): string {
  const starts = [process.cwd(), __dirname];
  for (const start of starts) {
    let dir = start;
    for (let hop = 0; hop < 8; hop += 1) {
      if (
        existsSync(join(dir, 'data', 'aircraft_types.csv')) &&
        existsSync(join(dir, 'data', 'classification_rules.yaml'))
      ) {
        return dir;
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  throw new Error(
    'CargoLift data files were not found. Run the API from the repo.',
  );
}
