// Run after npm run build. No live account or network is used.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { datasets, assistantJob, readings } from "../assistant-data.mjs";

test("an archive question grants only the selected dates, turbines and sample version", async () => {
  process.env.MIRA_TOKEN = randomUUID();
  const archive = (await datasets()).find(d => d.id === "kelmarsh");
  const args = { question:"Compare wind speeds", dataset:archive.id, version:archive.version,
    turbines:["1","2"], from:"2016-01-03", to:"2016-01-03", issued_at:Date.now() };
  const job = await assistantJob("sample-job", args);
  assert.deepEqual(await assistantJob("sample-job",args),job);
  const params = new URL(job.data_url).searchParams;
  const first = await readings(params);
  assert.equal(first.matched_rows,48);
  assert.equal(first.rows.length,8);
  params.set("offset",String(first.next_offset));
  assert.notDeepEqual((await readings(params)).rows[0],first.rows[0]);
  for (const [key,value] of [["from","2016-01-02"],["turbines","3"],["ticket","invalid"]]) {
    const invalid = new URLSearchParams(params);
    invalid.set(key,value);
    await assert.rejects(readings(invalid),{status:403});
  }
  await assert.rejects(assistantJob("sample-job",{...args,version:"old"}),{status:409});
  await assert.rejects(assistantJob("sample-job",{...args,issued_at:Date.now()-610_000}),{status:400});
});
