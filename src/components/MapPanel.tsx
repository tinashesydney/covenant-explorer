import L from "leaflet";
import { useEffect, useRef } from "react";
import { copy } from "../copy";
import { passageById } from "../lib/explore";
import type { Location, Study } from "../types";
import "leaflet/dist/leaflet.css";

interface MapPanelProps {
  study: Study;
  emphasis: string[];
  activeId: string | null;
  visible: boolean;
  theme: "light" | "dark";
  onPlace: (id: string) => void;
  onPassage: (id: string) => void;
}

interface WaterProps {
  kind: "lake" | "river";
  name: string;
  label: [number, number];
}

interface WaterFeature {
  type: "Feature";
  properties: WaterProps;
  geometry: GeoJSON.Geometry;
}

interface Basemap {
  land: L.GeoJSON;
  halo: L.GeoJSON;
  rivers: L.GeoJSON;
  lakes: L.GeoJSON;
  labels: L.LayerGroup;
  waters: WaterFeature[];
}

const WATER_LABELS: Record<string, string> = {
  "Sea of Galilee": "Sea of Galilee",
  "Dead Sea": "Dead Sea",
  "Jordan River": "Jordan",
  Nile: "Nile",
  Euphrates: "Euphrates",
  Tigris: "Tigris",
};

function formatCoord(latitude: number, longitude: number): string {
  const north = latitude >= 0 ? "N" : "S";
  const east = longitude >= 0 ? "E" : "W";
  return `${Math.abs(latitude).toFixed(4)}° ${north}, ${Math.abs(longitude).toFixed(4)}° ${east}`;
}

function landStyle(mode: "light" | "dark"): L.PathOptions {
  if (mode === "dark") {
    return { color: "#9bb0c9", weight: 0.8, fillColor: "#1a3d66", fillOpacity: 1, interactive: false };
  }
  return { color: "#0B2545", weight: 0.8, fillColor: "#f6f0e2", fillOpacity: 1, interactive: false };
}

function lakeStyle(mode: "light" | "dark"): L.PathOptions {
  if (mode === "dark") {
    return { color: "#e7f6ff", weight: 1.6, fillColor: "#8fd4f2", fillOpacity: 1, interactive: false };
  }
  return { color: "#083654", weight: 1.6, fillColor: "#1d6fa3", fillOpacity: 1, interactive: false };
}

function riverHaloStyle(mode: "light" | "dark"): L.PathOptions {
  if (mode === "dark") {
    return {
      color: "#d7f3ff",
      weight: 5,
      opacity: 0.9,
      lineCap: "round",
      lineJoin: "round",
      interactive: false,
    };
  }
  return {
    color: "#f4fbff",
    weight: 5.5,
    opacity: 0.95,
    lineCap: "round",
    lineJoin: "round",
    interactive: false,
  };
}

function riverCoreStyle(mode: "light" | "dark"): L.PathOptions {
  if (mode === "dark") {
    return { color: "#7ec8ea", weight: 2.4, opacity: 1, lineCap: "round", lineJoin: "round", interactive: false };
  }
  return { color: "#0b628f", weight: 2.5, opacity: 1, lineCap: "round", lineJoin: "round", interactive: false };
}

function lakeAccent(mode: "light" | "dark"): L.CircleMarkerOptions {
  if (mode === "dark") {
    return { color: "#e7f6ff", weight: 1, fillColor: "#8fd4f2", fillOpacity: 1 };
  }
  return { color: "#083654", weight: 1, fillColor: "#1d6fa3", fillOpacity: 1 };
}

function labelPlacement(name: string): { anchor: [number, number]; align: string } {
  if (name === "Sea of Galilee") return { anchor: [48, 26], align: "align-center" };
  if (name === "Euphrates" || name === "Tigris") return { anchor: [92, 8], align: "align-right" };
  if (name === "Nile") return { anchor: [46, 8], align: "align-center" };
  return { anchor: [0, 8], align: "align-left" };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const named: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return named[char] ?? char;
  });
}

async function readGeoJson(response: Response): Promise<GeoJSON.FeatureCollection> {
  if (!response.ok) throw new Error(`Map file returned ${response.status}`);
  return response.json() as Promise<GeoJSON.FeatureCollection>;
}

function asFeatures(data: GeoJSON.FeatureCollection): WaterFeature[] {
  return (data.features ?? []).filter((feature): feature is WaterFeature => {
    const props = feature.properties as WaterProps | null;
    return Boolean(props && (props.kind === "lake" || props.kind === "river") && props.name && props.label);
  });
}

function collection(features: WaterFeature[]): GeoJSON.FeatureCollection {
  return { type: "FeatureCollection", features: features as unknown as GeoJSON.Feature[] };
}

function applyBasemapTheme(pack: Basemap, theme: "light" | "dark") {
  pack.land.setStyle(landStyle(theme));
  pack.halo.setStyle(riverHaloStyle(theme));
  pack.rivers.setStyle(riverCoreStyle(theme));
  pack.lakes.setStyle(lakeStyle(theme));
}

function syncWaterLabels(pack: Basemap, theme: "light" | "dark", zoom: number) {
  pack.labels.clearLayers();
  const showText = zoom >= 5;
  for (const feature of pack.waters) {
    const [longitude, latitude] = feature.properties.label;
    const name = feature.properties.name;
    if (feature.properties.kind === "lake" && zoom < 6) {
      L.circleMarker([latitude, longitude], {
        ...lakeAccent(theme),
        radius: zoom >= 5 ? 4 : 6,
        interactive: false,
      }).addTo(pack.labels);
    }
    if (!showText) continue;
    const place = labelPlacement(name);
    const icon = L.divIcon({
      className: "water-label",
      html: `<span class="${place.align}">${escapeHtml(WATER_LABELS[name] ?? name)}</span>`,
      iconSize: [96, 14],
      iconAnchor: place.anchor,
    });
    L.marker([latitude, longitude], { icon, interactive: false, keyboard: false, zIndexOffset: -200 }).addTo(pack.labels);
  }
}

export function MapPanel({ study, emphasis, activeId, visible, theme, onPlace, onPassage }: MapPanelProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const basemapRef = useRef<Basemap | null>(null);
  const fittedRef = useRef(false);
  const themeRef = useRef(theme);
  const onPlaceRef = useRef(onPlace);
  onPlaceRef.current = onPlace;
  themeRef.current = theme;

  useEffect(() => {
    const node = frameRef.current;
    if (!node || mapRef.current) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const map = L.map(node, {
      scrollWheelZoom: false,
      minZoom: 2,
      maxZoom: 8,
      worldCopyJump: true,
      fadeAnimation: !reduceMotion,
      zoomAnimation: !reduceMotion,
      markerZoomAnimation: !reduceMotion,
    });
    map.setView([31.7, 35.6], 5);
    map.attributionControl.setPrefix("Leaflet");
    map.attributionControl.addAttribution("Made with Natural Earth 1:10m");
    const onZoom = () => {
      const pack = basemapRef.current;
      if (!pack || !mapRef.current) return;
      syncWaterLabels(pack, themeRef.current, mapRef.current.getZoom());
    };
    map.on("zoomend", onZoom);
    mapRef.current = map;
    return () => {
      map.off("zoomend", onZoom);
      map.remove();
      mapRef.current = null;
      basemapRef.current = null;
      fittedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let cancelled = false;
    const base = import.meta.env.BASE_URL;
    Promise.all([
      fetch(`${base}geo/ane_10m_land.geojson`, { credentials: "omit", referrerPolicy: "no-referrer" }).then(readGeoJson),
      fetch(`${base}geo/ane_10m_waters.geojson`, { credentials: "omit", referrerPolicy: "no-referrer" }).then(readGeoJson),
    ])
      .then(([landData, waterData]) => {
        if (cancelled || !mapRef.current) return;
        basemapRef.current?.land.remove();
        basemapRef.current?.halo.remove();
        basemapRef.current?.rivers.remove();
        basemapRef.current?.lakes.remove();
        basemapRef.current?.labels.remove();
        const waters = asFeatures(waterData);
        const rivers = collection(waters.filter((feature) => feature.properties.kind === "river"));
        const lakes = collection(waters.filter((feature) => feature.properties.kind === "lake"));
        const mode = themeRef.current;
        const land = L.geoJSON(landData, { style: () => landStyle(mode) });
        const halo = L.geoJSON(rivers, { style: () => riverHaloStyle(mode) });
        const riverLayer = L.geoJSON(rivers, { style: () => riverCoreStyle(mode) });
        const lakeLayer = L.geoJSON(lakes, { style: () => lakeStyle(mode) });
        const labels = L.layerGroup();
        land.addTo(mapRef.current);
        halo.addTo(mapRef.current);
        riverLayer.addTo(mapRef.current);
        lakeLayer.addTo(mapRef.current);
        labels.addTo(mapRef.current);
        land.bringToBack();
        lakeLayer.bringToFront();
        const pack: Basemap = { land, halo, rivers: riverLayer, lakes: lakeLayer, labels, waters };
        basemapRef.current = pack;
        syncWaterLabels(pack, mode, mapRef.current.getZoom());
      })
      .catch(() => {
        // The pins still work if the coastline file cannot be fetched.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const pack = basemapRef.current;
    const map = mapRef.current;
    if (!pack || !map) return;
    applyBasemapTheme(pack, theme);
    syncWaterLabels(pack, theme, map.getZoom());
  }, [theme]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const emphasisSet = new Set(emphasis);
    const markers: L.Marker[] = [];
    for (const location of study.locations) {
      if (!location.pinned || location.latitude == null || location.longitude == null) continue;
      const on = emphasisSet.has(location.id);
      const icon = L.divIcon({
        className: `leaflet-div-icon pin pin-${location.id}${on ? " is-on" : ""}`,
        html: `<span class="pin-dot"></span><span class="pin-name">${escapeHtml(location.ancientName.replace(/ of the .+$/i, ""))}</span>`,
        iconSize: on ? [28, 28] : [18, 18],
        iconAnchor: on ? [14, 14] : [9, 9],
      });
      const marker = L.marker([location.latitude, location.longitude], {
        icon,
        title: location.ancientName,
        keyboard: true,
        zIndexOffset: on ? 400 : 0,
      });
      marker.on("click", () => onPlaceRef.current(location.id));
      marker.addTo(map);
      markers.push(marker);
    }
    return () => {
      markers.forEach((marker) => marker.remove());
    };
  }, [study, emphasis]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !visible) return;
    const frame = window.requestAnimationFrame(() => {
      map.invalidateSize();
      const pins = study.locations.filter(
        (location) => location.pinned && location.latitude != null && location.longitude != null,
      );
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!fittedRef.current && pins.length) {
        map.fitBounds(
          pins.map((location) => [location.latitude as number, location.longitude as number]),
          { padding: [24, 24], animate: !reduce },
        );
        fittedRef.current = true;
      }
      if (!activeId) return;
      const place = study.locations.find((location) => location.id === activeId);
      if (!place?.pinned || place.latitude == null || place.longitude == null) return;
      const zoom = Math.max(map.getZoom(), 6);
      if (reduce) map.setView([place.latitude, place.longitude], zoom, { animate: false });
      else map.flyTo([place.latitude, place.longitude], zoom, { duration: 0.55 });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [visible, activeId, study]);

  const emphasisSet = new Set(emphasis);
  const ordered = [
    ...study.locations.filter((location) => emphasisSet.has(location.id)),
    ...study.locations.filter((location) => !emphasisSet.has(location.id)),
  ];

  return (
    <>
      <div ref={frameRef} className="map-frame" role="region" aria-label={copy.map} />
      <p className="map-note">{copy.mapNote}</p>
      <h3 className="chain-label">{copy.map}</h3>
      <ul className="place-list">
        {ordered.map((location) => (
          <li key={location.id}>
            <PlaceCard
              study={study}
              location={location}
              active={activeId === location.id}
              emphasised={emphasisSet.has(location.id)}
              onPlace={onPlace}
              onPassage={onPassage}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

function PlaceCard({
  study,
  location,
  active,
  emphasised,
  onPlace,
  onPassage,
}: {
  study: Study;
  location: Location;
  active: boolean;
  emphasised: boolean;
  onPlace: (id: string) => void;
  onPassage: (id: string) => void;
}) {
  const passages = location.passageIds
    .map((id) => passageById(study, id))
    .filter((passage) => passage != null);

  return (
    <article className={`place-card${emphasised ? " is-on" : ""}${location.pinned ? "" : " is-unpinned"}`}>
      <button
        type="button"
        data-place-id={location.id}
        aria-pressed={active}
        onClick={() => onPlace(location.id)}
      >
        <span className="place-name">{location.ancientName}</span>
        <span className="place-modern">
          {copy.modernLabel}: {location.modernName}, {location.country}
        </span>
      </button>
      {location.pinned && location.latitude != null && location.longitude != null ? (
        <p className="coords">
          {copy.coordinates}: {formatCoord(location.latitude, location.longitude)}
        </p>
      ) : (
        <p className="coords">{copy.unpinnedHeading}</p>
      )}
      <p>
        <strong>{copy.identificationLabel}. </strong>
        {location.identification.trim() ? location.identification : copy.notStated}
      </p>
      <p>
        <strong>{copy.roleLabel}. </strong>
        {location.role}
      </p>
      {passages.length ? (
        <div className="chip-row">
          <span>{copy.keyPassages}</span>
          {passages.map((passage) => (
            <button key={passage.id} type="button" onClick={() => onPassage(passage.id)}>
              {passage.reference}
            </button>
          ))}
        </div>
      ) : null}
    </article>
  );
}
