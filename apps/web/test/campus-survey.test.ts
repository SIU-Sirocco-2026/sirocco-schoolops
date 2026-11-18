// SPDX-License-Identifier: Apache-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { historicalCampusSurveys as campusSurveys, surveyFloorLabel } from "../src/campus-survey.js";

const surveyFor = (id: string) => campusSurveys.find(c => c.id === id);

function rows(text: string) {
  const result: string[][] = []; let row: string[] = [], value = "", quoted = false;
  for(let i=0;i<text.length;i++) {
    const ch = text[i];
    if(ch === '"') { if(quoted && text[i+1] === '"') { value += '"'; i++; } else quoted = !quoted; }
    else if(!quoted && (ch === ',' || ch === '\n' || ch === '\r')) {
      row.push(value); value = "";
      if(ch !== ',') { result.push(row); row = []; if(ch === '\r' && text[i+1] === '\n') i++; }
    } else value += ch;
  }
  if(value || row.length) { row.push(value); result.push(row); }
  return result;
}
test("all normalized floor entries retain their exact source cell text", () => {
  const csv = rows(readFileSync(new URL("../../../data/surveys/siu-campus-2026-11-06.csv", import.meta.url), "utf8"));
  for(const campus of campusSurveys) for(const floor of campus.floors) {
    const col = floor.cell.charCodeAt(0) - 65, row = Number(floor.cell.slice(1)) - 1;
    assert.equal(floor.original.trim(), csv[row]?.[col]?.trim(), floor.cell);
  }
  assert.equal(campusSurveys.length, 6);
  assert.equal(campusSurveys.flatMap(c => c.floors).length, 30);
});
test("missing counts and unlisted floors stay unknown rather than becoming invented rooms", () => {
  assert.equal(surveyFor("SIU-FLE")!.floors.find(f => f.level === "3")!.rooms, 3);
  assert.equal(surveyFor("SIU-DOA")!.floors.find(f => f.level === "M")!.rooms, null);
  assert.equal(surveyFor("SIU-FLE")!.floors.find(f => f.level === "Thượng")!.rooms, null);
  assert.equal(surveyFor("SIU-GRAD")!.floors.length, 0);
  assert.equal(surveyFor("SIU-GRAD")!.noteCell, "C11");
  assert.equal(surveyFor("SIU-LEW")!.floors.some(f => f.level === "6"), false);
  assert.equal(surveyFor("SIU-DOA")!.floors.find(f => f.level === "4")!.rooms, 4);
  assert.equal(surveyFor("SIU-LEW")!.floors.find(f => f.level === "3")!.rooms, 4);
  assert.equal(surveyFloorLabel("M"), "Tầng M");
  assert.equal(surveyFloorLabel("Trệt"), "Tầng trệt");
});

test("current building and floor views follow room.txt including basement, unnamed rooms and uncoded venues", async () => {
  const { campusSurveys: current, surveyFor: sourceFor } = await import("../src/campus-survey.js");
  assert.equal(current.length, 6);
  assert.equal(sourceFor("SIU-FLE")!.floors.find(f=>f.level.toLowerCase()==="hầm")!.rooms, 2);
  assert.equal(sourceFor("SIU-MCC")!.floors.find(f=>f.level==="4")!.rooms, 3);
  assert.match(sourceFor("SIU-MCC")!.floors.find(f=>f.level==="1")!.use, /MCC101/);
  assert.equal(sourceFor("SIU-DOA")!.floors.find(f=>f.level==="4")!.rooms, 6);
  assert.match(sourceFor("SIU-DOA")!.floors.find(f=>f.level.toLowerCase()==="trệt")!.use, /Diên Hồng/);
  assert.equal(current.flatMap(c=>c.floors).reduce((n,f)=>n+(f.rooms||0),0), 71);
});
