import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { WorkLocation } from '../data/timelyData';

interface GeofenceMapProps {
  locations: WorkLocation[];
  /** Simulated or real user position pin */
  userPosition?: { lat: number; lng: number } | null;
  /** Whether the user is inside an allowed geofence */
  userInside?: boolean;
  /** Optional draft pin when an admin is placing a new job location */
  draftPin?: { lat: number; lng: number; radiusMeters: number } | null;
  /** Optional today's attendance markers for admin overview */
  attendancePins?: { lat: number; lng: number; label: string; inside: boolean }[];
  /** Optional patrol checkpoints */
  checkpointPins?: { lat: number; lng: number; label: string; done: boolean }[];
  /** Optional GPS track, oldest point first */
  track?: { lat: number; lng: number }[];
  /** Click callback on the map canvas */
  onMapClick?: (lat: number, lng: number) => void;
  heightClass?: string;
  center?: [number, number];
  zoom?: number;
}

const NO_PINS: NonNullable<GeofenceMapProps['checkpointPins']> = [];
const NO_TRACK: NonNullable<GeofenceMapProps['track']> = [];

export function GeofenceMap({
  locations,
  userPosition,
  userInside = false,
  draftPin,
  attendancePins = [],
  checkpointPins = NO_PINS,
  track = NO_TRACK,
  onMapClick,
  heightClass = 'h-72',
  center = [47.9185, 106.9176],
  zoom = 14,
}: GeofenceMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const onClickRef = useRef(onMapClick);

  useEffect(() => {
    onClickRef.current = onMapClick;
  }, [onMapClick]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center,
      zoom,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => {
      if (onClickRef.current) {
        onClickRef.current(
          Number(e.latlng.lat.toFixed(6)),
          Number(e.latlng.lng.toFixed(6)),
        );
      }
    });

    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-render markers & geofence circles whenever data changes
  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    // Job locations + radius circles (default 100m)
    locations.forEach((loc) => {
      L.circle([loc.lat, loc.lng], {
        radius: loc.radiusMeters,
        color: '#2563EB',
        weight: 2,
        fillColor: '#2563EB',
        fillOpacity: 0.14,
      }).addTo(group);

      L.circleMarker([loc.lat, loc.lng], {
        radius: 6,
        color: '#FFFFFF',
        weight: 2,
        fillColor: '#2563EB',
        fillOpacity: 1,
      })
        .bindTooltip(`${loc.name} (${loc.radiusMeters}m)`, { direction: 'top' })
        .addTo(group);
    });

    if (track.length > 0) {
      L.polyline(
        track.map((p) => [p.lat, p.lng] as [number, number]),
        { color: '#7C3AED', weight: 4, opacity: 0.8 },
      ).addTo(group);
    }

    checkpointPins.forEach((pin) => {
      L.circleMarker([pin.lat, pin.lng], {
        radius: 9,
        color: pin.done ? '#16A34A' : '#64748B',
        weight: 3,
        fillColor: '#FFFFFF',
        fillOpacity: 1,
      })
        .bindTooltip(pin.label, { direction: 'top' })
        .addTo(group);
    });

    // Attendance markers (admin view)
    attendancePins.forEach((pin) => {
      L.circleMarker([pin.lat, pin.lng], {
        radius: 6,
        color: '#FFFFFF',
        weight: 2,
        fillColor: pin.inside ? '#16A34A' : '#D97706',
        fillOpacity: 1,
      })
        .bindTooltip(pin.label, { direction: 'top' })
        .addTo(group);
    });

    // Admin draft job location pin
    if (draftPin) {
      L.circle([draftPin.lat, draftPin.lng], {
        radius: draftPin.radiusMeters,
        color: '#0F172A',
        weight: 2,
        dashArray: '5 4',
        fillColor: '#2563EB',
        fillOpacity: 0.22,
      }).addTo(group);

      L.circleMarker([draftPin.lat, draftPin.lng], {
        radius: 7,
        color: '#FFFFFF',
        weight: 2,
        fillColor: '#0F172A',
        fillOpacity: 1,
      })
        .bindTooltip(`New location (${draftPin.radiusMeters}m)`, { direction: 'top', permanent: true })
        .addTo(group);
    }

    // Employee GPS pin
    if (userPosition) {
      L.circleMarker([userPosition.lat, userPosition.lng], {
        radius: 8,
        color: '#FFFFFF',
        weight: 2.5,
        fillColor: userInside ? '#16A34A' : '#DC2626',
        fillOpacity: 1,
      })
        .bindTooltip(userInside ? 'Inside radius' : 'Outside radius', { direction: 'top' })
        .addTo(group);
    }
  }, [locations, userPosition, userInside, draftPin, attendancePins, checkpointPins, track]);

  // Smoothly pan to draft pin or user pin changes if far away
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (draftPin) {
      map.panTo([draftPin.lat, draftPin.lng], { animate: true });
    }
  }, [draftPin?.lat, draftPin?.lng]);

  return (
    <div
      ref={containerRef}
      className={`w-full ${heightClass} rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 ${
        onMapClick ? 'cursor-crosshair' : ''
      }`}
    />
  );
}
