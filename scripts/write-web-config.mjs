import { writeFileSync } from 'node:fs';

const apiUrl = process.env.API_URL || 'http://localhost:3000/api/v1';
writeFileSync(
  new URL('../apps/web/public/config.json', import.meta.url),
  JSON.stringify({ apiUrl }, null, 2) + '\n',
);
console.log(`Wrote apps/web/public/config.json with apiUrl=${apiUrl}`);
