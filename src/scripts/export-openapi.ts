import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import swaggerJSDoc from 'swagger-jsdoc';
import { swaggerOptions } from '../swaggerOptions.js';

/** Writes the OpenAPI spec to docs/api/openapi.json for the frontend types. */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const target = path.join(root, 'docs/api/openapi.json');

const spec = swaggerJSDoc(swaggerOptions) as Record<string, unknown>;
// Environment-specific server URLs do not belong in the shared contract.
spec.servers = [{ url: '/', description: 'The API origin' }];

mkdirSync(path.dirname(target), { recursive: true });
writeFileSync(target, `${JSON.stringify(spec, null, 2)}\n`);
process.stdout.write(`OpenAPI spec written to ${path.relative(root, target)}\n`);
