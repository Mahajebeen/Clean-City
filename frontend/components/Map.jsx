"use client";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";

const COLOUR = { high: "#c62828", medium: "#f5a300", low: "#0f7a55" };
const START = [11.0168, 76.9558]; // Coimbatore

/** `onPick` makes the map tappable. `points` are {id, lat, lng, priority, title}. */
export default function Map({ points, onPick, onOpen, label }) {
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const handlers = useRef({});
  handlers.current = { onPick, onOpen };

  useEffect(() => {
    let gone = false;
    import("leaflet").then(({ default: L }) => {
      if (gone) return;
      if (!map.current) {
        map.current = L.map(box.current, { scrollWheelZoom: false, zoomAnimation: false, fadeAnimation: false }).setView(START, 13);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19, attribution: "&copy; OpenStreetMap contributors",
        }).addTo(map.current);
        layer.current = L.layerGroup().addTo(map.current);
        map.current.on("click", (e) => handlers.current.onPick?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
      }
      layer.current.clearLayers();
      points.forEach((p) => {
        const dot = L.circleMarker([p.lat, p.lng], {
          radius: 10, color: "#fff", weight: 3, fillColor: COLOUR[p.priority] || "#0b2545", fillOpacity: 1,
        }).addTo(layer.current);
        if (p.title) dot.bindTooltip(document.createTextNode(p.title));
        dot.on("click", () => handlers.current.onOpen?.(p.id));
      });
      if (points.length === 1) map.current.setView([points[0].lat, points[0].lng], 16, { animate: false });
      else if (points.length) map.current.fitBounds(points.map((p) => [p.lat, p.lng]), { padding: [40, 40], maxZoom: 16, animate: false });
    });
    return () => { gone = true; };
  }, [JSON.stringify(points)]);

  useEffect(() => () => { map.current?.remove(); map.current = null; }, []);
  return <div ref={box} className="map" role="region" aria-label={label} />;
}
