import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const land = JSON.parse(readFileSync(new URL("../public/geo/ane_10m_land.geojson", import.meta.url), "utf8"));
const waters = JSON.parse(readFileSync(new URL("../public/geo/ane_10m_waters.geojson", import.meta.url), "utf8"));
const source = readFileSync(new URL("../public/geo/SOURCE.txt", import.meta.url), "utf8");
const licence = readFileSync(new URL("../DATA-LICENSE.md", import.meta.url), "utf8");
const mapPanel = readFileSync(new URL("../src/components/MapPanel.tsx", import.meta.url), "utf8");

function countCoords(node: unknown): number {
  if (!Array.isArray(node)) return 0;
  if (typeof node[0] === "number") return 1;
  return node.reduce((sum: number, child: unknown) => sum + countCoords(child), 0);
}

function walkCoords(node: unknown, visit: (longitude: number, latitude: number) => void) {
  if (!Array.isArray(node)) return;
  if (typeof node[0] === "number" && typeof node[1] === "number") {
    visit(node[0], node[1]);
    return;
  }
  for (const child of node) walkCoords(child, visit);
}

test("clipped 1:10m land covers the ancient Near East sheet", () => {
  expect(land.type).toBe("FeatureCollection");
  expect(land.features.length).toBeGreaterThan(50);
  let vertices = 0;
  let minLon = 180;
  let maxLon = -180;
  let minLat = 90;
  let maxLat = -90;
  for (const feature of land.features) {
    vertices += countCoords(feature.geometry.coordinates);
    walkCoords(feature.geometry.coordinates, (longitude, latitude) => {
      minLon = Math.min(minLon, longitude);
      maxLon = Math.max(maxLon, longitude);
      minLat = Math.min(minLat, latitude);
      maxLat = Math.max(maxLat, latitude);
    });
  }
  expect(vertices).toBeGreaterThan(15000);
  expect(minLon).toBeGreaterThanOrEqual(17.9);
  expect(maxLon).toBeLessThanOrEqual(56.1);
  expect(minLat).toBeGreaterThanOrEqual(11.9);
  expect(maxLat).toBeLessThanOrEqual(43.1);
  expect(minLat).toBeLessThan(20);
  expect(maxLat).toBeGreaterThan(42);
});

interface WaterFeature {
  properties: { name: string; kind: string };
  geometry: { coordinates: unknown };
}

test("inland biblical waters are named Natural Earth geometries", () => {
  const features = waters.features as WaterFeature[];
  const byName = new Map(features.map((feature) => [feature.properties.name, feature]));
  expect([...byName.keys()].sort()).toEqual([
    "Dead Sea",
    "Euphrates",
    "Jordan River",
    "Nile",
    "Sea of Galilee",
    "Tigris",
  ]);
  const feature = (name: string): WaterFeature => {
    const found = byName.get(name);
    if (!found) throw new Error(`missing ${name}`);
    return found;
  };
  expect(feature("Sea of Galilee").properties.kind).toBe("lake");
  expect(feature("Dead Sea").properties.kind).toBe("lake");
  expect(countCoords(feature("Sea of Galilee").geometry.coordinates)).toBeGreaterThan(20);
  expect(countCoords(feature("Dead Sea").geometry.coordinates)).toBeGreaterThan(40);
  expect(countCoords(feature("Jordan River").geometry.coordinates)).toBeGreaterThan(100);
  for (const name of ["Nile", "Euphrates", "Tigris", "Jordan River"]) {
    expect(feature(name).properties.kind).toBe("river");
  }
});

test("map sources document the 1:10m clip and the panel loads it", () => {
  expect(source).toMatch(/1:10m/);
  expect(source).toMatch(/Sea of Galilee/);
  expect(source).toMatch(/Dead Sea/);
  expect(source).toMatch(/Jordan/);
  expect(source).toMatch(/Nile/);
  expect(source).toMatch(/Euphrates/);
  expect(source).toMatch(/Tigris/);
  expect(source).toMatch(/public domain/i);
  expect(licence).toMatch(/1:10m/);
  expect(licence).not.toMatch(/110m/);
  expect(mapPanel).toContain("geo/ane_10m_land.geojson");
  expect(mapPanel).toContain("geo/ane_10m_waters.geojson");
  expect(mapPanel).not.toContain("ne_110m");
});
