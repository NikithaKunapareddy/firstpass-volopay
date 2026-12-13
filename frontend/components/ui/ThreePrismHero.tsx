"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";

export function ThreePrismHero({
  className = "h-56 w-full",
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const width = el.clientWidth || (compact ? 180 : 380);
    const height = el.clientHeight || (compact ? 140 : 240);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.z = compact ? 5.2 : 6.4;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    } catch {
      return;
    }
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.appendChild(renderer.domElement);

    const ambient = new THREE.AmbientLight(0xffffff, 0.85);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0x3578f6, 2.2);
    keyLight.position.set(4, 5, 6);
    scene.add(keyLight);

    const rimViolet = new THREE.PointLight(0x8b5cf6, 2.5, 18);
    rimViolet.position.set(-4, 2, 4);
    scene.add(rimViolet);

    const rimEmerald = new THREE.PointLight(0x10b981, 2.2, 18);
    rimEmerald.position.set(3, -3, 3);
    scene.add(rimEmerald);

    const group = new THREE.Group();
    scene.add(group);

    // Core crystalline icosahedron in glass-like electric blue + violet tint
    const coreGeom = new THREE.IcosahedronGeometry(compact ? 1.15 : 1.35, 0);
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: 0x3578f6,
      emissive: 0x1e1b4b,
      roughness: 0.18,
      metalness: 0.45,
      clearcoat: 0.9,
      transparent: true,
      opacity: 0.88,
      flatShading: true,
    });
    const coreMesh = new THREE.Mesh(coreGeom, coreMat);
    group.add(coreMesh);

    // Outer geometric wireframe cage in Violet
    const wireGeom = new THREE.IcosahedronGeometry(compact ? 1.55 : 1.85, 1);
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x8b5cf6,
      wireframe: true,
      transparent: true,
      opacity: 0.42,
    });
    const wireMesh = new THREE.Mesh(wireGeom, wireMat);
    group.add(wireMesh);

    // Three multi-spectrum orbital torus rings (Emerald, Orange, Red)
    const ringSpecs = [
      { radius: compact ? 1.9 : 2.35, color: 0x10b981, rx: Math.PI / 3, ry: 0.25 },
      { radius: compact ? 2.15 : 2.65, color: 0xf97316, rx: -Math.PI / 3.5, ry: 1.1 },
      { radius: compact ? 2.4 : 2.95, color: 0xf16a73, rx: Math.PI / 6, ry: -0.9 },
    ];
    const rings: { mesh: THREE.Mesh; geom: THREE.TorusGeometry; mat: THREE.MeshBasicMaterial }[] = [];
    ringSpecs.forEach((spec) => {
      const geom = new THREE.TorusGeometry(spec.radius, 0.025, 12, 72);
      const mat = new THREE.MeshBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: 0.72,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.rotation.x = spec.rx;
      mesh.rotation.y = spec.ry;
      group.add(mesh);
      rings.push({ mesh, geom, mat });
    });

    // Multi-colored 3D orbital nodes
    const nodeColors = [0x10b981, 0x3578f6, 0x8b5cf6, 0xf97316, 0xf16a73];
    const nodeMeshes: { mesh: THREE.Mesh; geom: THREE.SphereGeometry; mat: THREE.MeshBasicMaterial; phase: number; speed: number; radius: number }[] = [];
    nodeColors.forEach((hex, idx) => {
      const geom = new THREE.SphereGeometry(compact ? 0.08 : 0.1, 16, 16);
      const mat = new THREE.MeshBasicMaterial({ color: hex });
      const mesh = new THREE.Mesh(geom, mat);
      group.add(mesh);
      nodeMeshes.push({
        mesh,
        geom,
        mat,
        phase: (idx / nodeColors.length) * Math.PI * 2,
        speed: 0.7 + idx * 0.16,
        radius: (compact ? 1.9 : 2.4) + (idx % 2) * 0.35,
      });
    });

    let targetRx = 0;
    let targetRy = 0;
    const onPointerMove = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = (e.clientX - rect.left) / rect.width - 0.5;
      const ny = (e.clientY - rect.top) / rect.height - 0.5;
      targetRy = nx * 0.7;
      targetRx = -ny * 0.55;
    };
    el.addEventListener("pointermove", onPointerMove);

    let animId = 0;
    let t = 0;
    const renderFrame = () => {
      t += 0.014;
      coreMesh.rotation.y += 0.011;
      coreMesh.rotation.x += 0.005;
      wireMesh.rotation.y -= 0.006;
      wireMesh.rotation.z += 0.004;

      rings.forEach((r, idx) => {
        r.mesh.rotation.z += 0.004 * (idx % 2 === 0 ? 1 : -1);
      });

      nodeMeshes.forEach((n, idx) => {
        const a = t * n.speed + n.phase;
        n.mesh.position.set(
          Math.cos(a) * n.radius,
          Math.sin(a * 0.8 + idx) * (n.radius * 0.52),
          Math.sin(a) * n.radius
        );
      });

      group.rotation.x += (targetRx - group.rotation.x) * 0.06;
      group.rotation.y += (targetRy - group.rotation.y) * 0.06;
      renderer.render(scene, camera);

      if (!reducedMotion) {
        animId = requestAnimationFrame(renderFrame);
      }
    };
    renderFrame();

    const onResize = () => {
      if (!el) return;
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", onResize);

    return () => {
      cancelAnimationFrame(animId);
      el.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("resize", onResize);
      renderer.dispose();
      coreGeom.dispose();
      coreMat.dispose();
      wireGeom.dispose();
      wireMat.dispose();
      rings.forEach((r) => {
        r.geom.dispose();
        r.mat.dispose();
      });
      nodeMeshes.forEach((n) => {
        n.geom.dispose();
        n.mat.dispose();
      });
      if (renderer.domElement.parentNode === el) {
        el.removeChild(renderer.domElement);
      }
    };
  }, [compact]);

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden ${className}`}
      aria-hidden="true"
    />
  );
}
