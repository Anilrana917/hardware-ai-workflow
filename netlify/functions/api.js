import fs from 'node:fs';
import path from 'node:path';
import serverless from 'serverless-http';
import { createApp } from '../../backend/src/app.js';

function loadDataJson(filename) {
  const candidates = [
    path.resolve(process.cwd(), 'backend/src/data', filename),
    path.resolve(process.cwd(), 'src/data', filename),
    path.resolve(process.cwd(), 'data', filename),
  ];

  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    }
  }

  throw new Error(`Could not locate ${filename}. Checked: ${candidates.join(', ')}`);
}

const catalog = loadDataJson('catalog.json');
const initialStock = loadDataJson('stock.json');

const { app } = createApp({}, { catalog, initialStock });

export const handler = serverless(app);
