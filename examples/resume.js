/* eslint-disable unicorn/no-process-exit */
/* eslint-disable no-console */

/**
 * Example demonstrating resume functionality for listing dependents
 *
 * This example shows how to:
 * 1. Use onProgress callback to track progress
 * 2. Save progress to a file incrementally
 * 3. Resume from a partial list using skipList
 */

import { createLogger } from 'bunyan-adaptor';
import { writeFile, readFile } from 'node:fs/promises';
import { fetchEcosystemDependents } from '../index.js';

const name = process.argv[2];
const resumeFrom = process.argv[3]; // Optional: path to partial results file

if (!name) {
  console.error('Usage: node examples/resume.js <package-name> [resume-from-file]');
  console.error('Example: node examples/resume.js mocha');
  console.error('Example: node examples/resume.js mocha ./partial-results.ndjson');
  process.exit(1);
}

const outputFile = resumeFrom || `${encodeURIComponent(name)}-dependents.ndjson`;
/** @type {Set<string>} */
const skipList = new Set();
let processedCount = 0;

// Load existing results if resuming
if (resumeFrom) {
  const content = await readFile(outputFile, 'utf8');
  if (content && !content.endsWith('\n')) {
    throw new Error('Resume file has an incomplete final line');
  }

  for (const line of content.split('\n').filter(Boolean)) {
    /** @type {unknown} */
    const item = JSON.parse(line);
    if (!item || typeof item !== 'object' || !('name' in item) || typeof item.name !== 'string' || !item.name) {
      throw new Error('Resume file contains an invalid package');
    }
    skipList.add(item.name);
  }

  processedCount = skipList.size;
  console.log(`Resuming from ${outputFile} with ${processedCount} packages already processed`);
} else {
  await writeFile(outputFile, '', { flag: 'wx' });
}

/** @type {import('../index.js').EcosystemDependentsOptions} */
const options = {
  logger: createLogger(),
  maxPages: 3, // Limit for demo purposes
  minDownloadsLastMonth: 100,
  onProgress: (progress) => {
    // Log progress updates
    console.log(`Page ${progress.page} | Processed: ${progress.itemsProcessed} | Current: ${progress.currentPackage}`);
  },
  skipList,
};

console.log(`Fetching dependents for "${name}"...`);

const result = fetchEcosystemDependents(name, options);

for await (const item of result) {
  // Write each item to file as we get it (incremental saving)
  const line = JSON.stringify(item) + '\n';

  await writeFile(outputFile, line, { flag: 'a' });
  processedCount++;
}

console.log(`\nCompleted! Total packages: ${processedCount}`);
console.log(`Results saved to: ${outputFile}`);
