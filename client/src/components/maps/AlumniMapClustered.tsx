// src/components/maps/AlumniMapClustered.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, Marker, Popup } from "react-leaflet";
import L from "leaflet";
import Supercluster from "supercluster";
import { useLocation } from "wouter";

import MapViewController from "@/components/maps/MapViewController";
import { createClusterIcon, createCustomIcon } from "@/components/maps/icons";
import SharedAlumniListModal from "@/components/analytics/SharedAlumniListModal";
import AlumniPopup from "@/components/maps/AlumniPopup";

export default function AlumniMapClustered({
  data,
  viewMode,
}: {
  data: any[];
  viewMode: "us" | "world";
}) {
  const [, setLocation] = useLocation();
  const [clusters, setClusters] = useState<any[]>([]);

  // Convert alumni data to GeoJSON points for Supercluster
  const points = useMemo(() => {
    const mappableData = Array.isArray(data) ? data.filter((alumni) => alumni.hasLocation) : [];
    return mappableData.map((alumni) => ({
      type: "Feature" as const,
      properties: alumni,
      geometry: {
        type: "Point" as const,
        coordinates: [parseFloat(alumni.longitude), parseFloat(alumni.latitude)],
      },
    }));
  }, [data]);

  // Create stable Supercluster index with ref to prevent infinite loops
  const clusterRef = useRef<Supercluster | null>(null);

  // Update cluster when points change
  useEffect(() => {
    const index = new Supercluster({
      radius: 50, // Cluster radius in pixels
      maxZoom: 20, // Max zoom to cluster points on
      minPoints: 2, // Minimum points to form a cluster
    });

    index.load(points);
    clusterRef.current = index;
  }, [points]);

  // Store map reference for cluster navigation
  const mapRef = useRef<L.Map | null>(null);

  // BREAK THE INFINITE LOOP - Use a stable effect that won't remount
  const hasInitialized = useRef(false);

  useEffect(() => {
    if (hasInitialized.current) return; // Prevent multiple initializations

    // This effect will only run once per component instance
    const initializeClusters = () => {
      if (!mapRef.current || !clusterRef.current) {
        setTimeout(initializeClusters, 50); // Retry until both refs are ready
        return;
      }

      const draw = () => {
        if (!mapRef.current || !clusterRef.current) return;
        try {
          const b = mapRef.current.getBounds();
          const bbox: [number, number, number, number] = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
          const next = clusterRef.current.getClusters(bbox, Math.floor(mapRef.current.getZoom()));
          setClusters(next);
        } catch (e) {
          console.warn("Cluster update failed:", e);
        }
      };

      let t: NodeJS.Timeout;
      const debounced = () => {
        clearTimeout(t);
        t = setTimeout(draw, 150);
      };

      // Initial draw
      draw();

      // Add map listener
      mapRef.current.on("moveend", debounced);

      hasInitialized.current = true;
    };

    initializeClusters();

    // Cleanup listener on unmount
    return () => {
      if (mapRef.current) {
        mapRef.current.off("moveend");
      }
    };
  }, []); // Empty dependency array - this should only run once

  // PHASE 3: State for list view popup
  const [showListView, setShowListView] = useState(false);
  const [listViewData, setListViewData] = useState<any[]>([]);

  // Cluster click: immediately show list of all alumni in the cluster
  const handleClusterClick = useCallback((clusterId: number, coordinates: [number, number]) => {
    console.log(`🎯 CLUSTER CLICK - showing list view`, { clusterId, coordinates });

    if (!clusterRef.current) {
      console.error(`❌ CLUSTER CLICK - no clusterRef`);
      return;
    }

    // Get ALL leaves (alumni) in this cluster, not just immediate children
    const leaves = clusterRef.current.getLeaves(clusterId, Infinity);
    console.log(`📋 CLUSTER ALUMNI:`, {
      clusterId,
      alumniCount: leaves.length,
      sample: leaves.slice(0, 5).map((c: any) => ({
        id: c.properties.id,
        name: `${c.properties.firstName} ${c.properties.lastName}`,
        college: c.properties.college,
      })),
    });

    // Show list view immediately instead of zooming
    setListViewData(leaves.map((c: any) => c.properties));
    setShowListView(true);
  }, []);

  const center: [number, number] = viewMode === "us" ? [37.5, -98.5795] : [20, 0];
  const zoom = viewMode === "us" ? 3.5 : 2;

  return (
    <div className="h-96 w-full rounded-lg overflow-hidden">
      <MapContainer
        center={center}
        zoom={zoom}
        style={{ height: "100%", width: "100%" }}
        whenReady={(e) => (mapRef.current = e.target)}
      >
        <MapViewController viewMode={viewMode} />
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {clusters.map((item) => {
          const [lng, lat] = item.geometry.coordinates;
          const isCluster = item.properties.cluster;
          if (isCluster) {
            return (
              <Marker
                key={`cluster-${item.properties.cluster_id}`}
                position={[lat, lng]}
                icon={createClusterIcon(item.properties.point_count)}
                eventHandlers={{ click: () => handleClusterClick(item.properties.cluster_id, [lng, lat]) }}
              />
            );
          }
          const alumni = item.properties;
          return (
            <Marker
              key={`alumni-${alumni.id}`}
              position={[lat, lng]}
              icon={createCustomIcon(alumni.trackingStatus)}
            >
              <Popup>
                <AlumniPopup alumni={alumni} onNavigate={setLocation} />
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>

      <SharedAlumniListModal
        isOpen={showListView}
        onClose={() => setShowListView(false)}
        alumni={listViewData}
        onNavigateToAlumni={setLocation}
      />
    </div>
  );
}