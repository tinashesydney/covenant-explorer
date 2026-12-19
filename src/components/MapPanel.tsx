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

function formatCoord(latitude: number, longitude: number): string {
  const north = latitude >= 0 ? "N" : "S";
  const east = longitude >= 0 ? "E" : "W";
  return `${Math.abs(latitude).toFixed(4)}° ${north}, ${Math.abs(longitude).toFixed(4)}° ${east}`;
}

function landStyle(mode: "light" | "dark"): L.PathOptions {
  if (mode === "dark") {
    return { color: "#9bb0c9", weight: 0.8, fillColor: "#1a3d66", fillOpacity: 1 };
  }
  return { color: "#0B2545", weight: 0.8, fillColor: "#f6f0e2", fillOpacity: 1 };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const named: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return named[char] ?? char;
  });
}

export function MapPanel({ study, emphasis, activeId, visible, theme, onPlace, onPassage }: MapPanelProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const landRef = useRef<L.GeoJSON | null>(null);
  const fittedRef = useRef(false);
  const themeRef = useRef(theme);
  const onPlaceRef = useRef(onPlace);
  onPlaceRef.current = onPlace;
  themeRef.current = theme;

  useEffect(() => {
    const node = frameRef.current;
    if (!node || mapRef.current) return;
    const map = L.map(node, { scrollWheelZoom: false, minZoom: 2, maxZoom: 7, worldCopyJump: true });
    map.setView([31.5, 35.2], 3);
    map.attributionControl.setPrefix("Leaflet");
    map.attributionControl.addAttribution("Made with Natural Earth");
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      landRef.current = null;
      fittedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let cancelled = false;
    const url = `${import.meta.env.BASE_URL}geo/ne_110m_land.geojson`;
    fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`Coastline file returned ${response.status}`);
        return response.json() as Promise<GeoJSON.GeoJsonObject>;
      })
      .then((data) => {
        if (cancelled || !mapRef.current) return;
        landRef.current?.remove();
        const layer = L.geoJSON(data, { style: () => landStyle(themeRef.current) });
        layer.addTo(mapRef.current);
        layer.bringToBack();
        landRef.current = layer;
      })
      .catch(() => {
        // The pins still work if the coastline file cannot be fetched.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    landRef.current?.setStyle(landStyle(theme));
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
      if (!fittedRef.current && pins.length) {
        map.fitBounds(
          pins.map((location) => [location.latitude as number, location.longitude as number]),
          { padding: [24, 24] },
        );
        fittedRef.current = true;
      }
      if (!activeId) return;
      const place = study.locations.find((location) => location.id === activeId);
      if (!place?.pinned || place.latitude == null || place.longitude == null) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      map.flyTo([place.latitude, place.longitude], Math.max(map.getZoom(), 6), { duration: reduce ? 0 : 0.55 });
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
        {location.identification}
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
