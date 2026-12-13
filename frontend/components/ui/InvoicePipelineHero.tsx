"use client";

import { Component, useEffect, useMemo, useRef, type ReactNode } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useReducedMotion } from "framer-motion";
import {
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  Shape,
  SRGBColorSpace,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three";
import { useTheme } from "@/lib/theme";

type ThemeMode = "light" | "dark";

interface Palette {
  bg: string;
  gridMain: string;
  gridSub: string;
  docSurface: string;
  docEdge: string;
  docShadow: string;
  scannerBase: string;
  scannerMetal: string;
  scannerGlass: string;
  blue: string;
  cyan: string;
  teal: string;
  emerald: string;
  navyText: string;
  mutedText: string;
  ambientIntensity: number;
  keyIntensity: number;
}

const PALETTES: Record<ThemeMode, Palette> = {
  dark: {
    bg: "#081226",
    gridMain: "#1e3a6d",
    gridSub: "#122447",
    docSurface: "#f8fafc",
    docEdge: "#cbd5e1",
    docShadow: "#030916",
    scannerBase: "#0f2347",
    scannerMetal: "#6488c4",
    scannerGlass: "#1e4b8f",
    blue: "#3b82f6",
    cyan: "#38bdf8",
    teal: "#14b8a6",
    emerald: "#10b981",
    navyText: "#0f172a",
    mutedText: "#64748b",
    ambientIntensity: 0.9,
    keyIntensity: 2.1,
  },
  light: {
    bg: "#e9f2ff",
    gridMain: "#9ec0ee",
    gridSub: "#c8ddf9",
    docSurface: "#ffffff",
    docEdge: "#dbeafe",
    docShadow: "#93b8ea",
    scannerBase: "#dbeafe",
    scannerMetal: "#5b82bf",
    scannerGlass: "#93c5fd",
    blue: "#2563eb",
    cyan: "#0284c7",
    teal: "#0d9488",
    emerald: "#059669",
    navyText: "#0f2544",
    mutedText: "#475569",
    ambientIntensity: 1.15,
    keyIntensity: 1.85,
  },
};

function createRoundedSlabGeometry(width: number, height: number, depth: number, radius = 0.08): ExtrudeGeometry {
  const hw = width / 2;
  const hh = height / 2;
  const r = Math.min(radius, hw, hh);
  const shape = new Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geom = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 3,
  });
  geom.center();
  return geom;
}

function createDocumentTexture(
  title: string,
  subtitle: string,
  accentHex: string,
  rows: number,
  verified = false,
): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 660;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle top accent bar
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 0, canvas.width, 20);

    // Header badge
    ctx.fillStyle = accentHex;
    ctx.beginPath();
    ctx.roundRect(38, 52, 168, 42, 10);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.font = "700 22px Inter, system-ui, sans-serif";
    ctx.fillText(title, 54, 80);

    // Subtitle
    ctx.fillStyle = "#475569";
    ctx.font = "600 20px Inter, system-ui, sans-serif";
    ctx.fillText(subtitle, 38, 134);

    // Divider
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(38, 158, 436, 3);

    // Structured line items
    for (let i = 0; i < rows; i++) {
      const y = 190 + i * 74;
      ctx.fillStyle = i % 2 === 0 ? "#f1f5f9" : "#f8fafc";
      ctx.beginPath();
      ctx.roundRect(38, y, 436, 52, 10);
      ctx.fill();

      // Left indicator dot
      ctx.fillStyle = verified ? "#10b981" : accentHex;
      ctx.beginPath();
      ctx.arc(64, y + 26, 7, 0, Math.PI * 2);
      ctx.fill();

      // Description bar
      ctx.fillStyle = "#94a3b8";
      ctx.beginPath();
      ctx.roundRect(88, y + 18, 190 - (i % 2) * 32, 14, 7);
      ctx.fill();

      // Amount pill
      ctx.fillStyle = verified ? "#d1fae5" : "#dbeafe";
      ctx.beginPath();
      ctx.roundRect(360, y + 14, 94, 24, 8);
      ctx.fill();
    }

    // Bottom summary bar
    ctx.fillStyle = verified ? "#ecfdf5" : "#eff6ff";
    ctx.beginPath();
    ctx.roundRect(38, 560, 436, 62, 12);
    ctx.fill();

    ctx.fillStyle = verified ? "#059669" : "#1e40af";
    ctx.font = "700 22px Inter, system-ui, sans-serif";
    ctx.fillText(verified ? "READY FOR SUBMISSION" : "100% DETERMINISTIC", 60, 599);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createCheckpointTexture(label: string, active: boolean, palette: Palette): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = active ? palette.emerald : palette.scannerBase;
    ctx.beginPath();
    ctx.roundRect(8, 16, 240, 96, 24);
    ctx.fill();

    ctx.strokeStyle = active ? "#6ee7b7" : palette.cyan;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = active ? "#ffffff" : palette.blue;
    ctx.font = "700 34px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 128, 66);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

interface DocumentSlabProps {
  position: [number, number, number];
  rotation: [number, number, number];
  size: [number, number, number];
  title: string;
  subtitle: string;
  accent: string;
  rows: number;
  verified?: boolean;
  palette: Palette;
  floatPhase: number;
  floatAmp?: number;
  motion: boolean;
  enterOffset?: number;
}

function DocumentSlab({
  position,
  rotation,
  size,
  title,
  subtitle,
  accent,
  rows,
  verified = false,
  palette,
  floatPhase,
  floatAmp = 0.055,
  motion,
  enterOffset = 0,
}: DocumentSlabProps) {
  const groupRef = useRef<Group>(null);
  const [w, h, d] = size;

  const slabGeom = useMemo(() => createRoundedSlabGeometry(w, h, d, 0.08), [w, h, d]);
  const docTex = useMemo(
    () => createDocumentTexture(title, subtitle, accent, rows, verified),
    [title, subtitle, accent, rows, verified],
  );

  useEffect(() => {
    return () => {
      slabGeom.dispose();
      docTex.dispose();
    };
  }, [slabGeom, docTex]);

  useFrame(({ clock }) => {
    if (!groupRef.current) return;
    if (!motion) {
      groupRef.current.position.set(position[0], position[1], position[2]);
      return;
    }
    const t = clock.getElapsedTime();
    const enter = Math.min(1, t / 1.15);
    const easedEnter = 1 - Math.pow(1 - enter, 3);
    const dy = Math.sin(t * 1.1 + floatPhase) * floatAmp;
    const dx = (1 - easedEnter) * enterOffset;
    groupRef.current.position.set(position[0] + dx, position[1] + dy, position[2]);
  });

  return (
    <group ref={groupRef} position={position} rotation={rotation}>
      <mesh geometry={slabGeom} castShadow receiveShadow>
        <meshStandardMaterial color={palette.docEdge} roughness={0.35} metalness={0.08} />
      </mesh>
      <mesh position={[0, 0, d / 2 + 0.017]}>
        <planeGeometry args={[w * 0.92, h * 0.92]} />
        <meshBasicMaterial map={docTex} />
      </mesh>
      {/* Soft shadow plate beneath document */}
      <mesh position={[0.04, -h / 2 - 0.14, -0.05]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w * 0.95, 0.5]} />
        <meshBasicMaterial color={palette.docShadow} transparent opacity={0.14} depthWrite={false} />
      </mesh>
    </group>
  );
}

function VerificationScanner({ palette, motion }: { palette: Palette; motion: boolean }) {
  const beamRef = useRef<Mesh>(null);
  const ringRef = useRef<Mesh>(null);
  const baseGeom = useMemo(() => createRoundedSlabGeometry(1.75, 0.22, 1.35, 0.14), []);

  useEffect(() => () => baseGeom.dispose(), [baseGeom]);

  useFrame(({ clock }) => {
    if (!motion) return;
    const t = clock.getElapsedTime();
    if (beamRef.current) {
      beamRef.current.position.y = 0.45 + Math.sin(t * 2.1) * 0.42;
    }
    if (ringRef.current) {
      const mat = ringRef.current.material as MeshStandardMaterial;
      mat.emissiveIntensity = 0.65 + Math.sin(t * 2.4) * 0.25;
    }
  });

  return (
    <group position={[0.05, -0.35, 0]} rotation={[0.08, -0.24, 0]}>
      {/* Scanner base plinth */}
      <mesh geometry={baseGeom} position={[0, -0.42, 0]} receiveShadow castShadow>
        <meshStandardMaterial color={palette.scannerBase} roughness={0.3} metalness={0.35} />
      </mesh>

      {/* Glowing cyan base rim */}
      <mesh ref={ringRef} position={[0, -0.3, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.78, 0.022, 12, 48]} />
        <meshStandardMaterial
          color={palette.cyan}
          emissive={palette.cyan}
          emissiveIntensity={0.8}
          roughness={0.2}
        />
      </mesh>

      {/* Left & right scanner pillars */}
      {[-0.76, 0.76].map((x) => (
        <mesh key={x} position={[x, 0.36, 0]} castShadow>
          <boxGeometry args={[0.12, 1.48, 0.18]} />
          <meshStandardMaterial color={palette.scannerMetal} roughness={0.25} metalness={0.65} />
        </mesh>
      ))}

      {/* Top scanner bridge */}
      <mesh position={[0, 1.12, 0]} castShadow>
        <boxGeometry args={[1.66, 0.12, 0.22]} />
        <meshStandardMaterial color={palette.scannerMetal} roughness={0.25} metalness={0.65} />
      </mesh>

      {/* Translucent glass scanning gate */}
      <mesh position={[0, 0.36, 0]}>
        <planeGeometry args={[1.4, 1.38]} />
        <meshPhysicalMaterial
          color={palette.scannerGlass}
          transparent
          opacity={0.2}
          roughness={0.12}
          metalness={0.1}
          side={DoubleSide}
        />
      </mesh>

      {/* Animated horizontal laser scan beam */}
      <mesh ref={beamRef} position={[0, 0.45, 0.02]}>
        <boxGeometry args={[1.44, 0.032, 0.08]} />
        <meshBasicMaterial color={palette.cyan} transparent opacity={0.92} />
      </mesh>
    </group>
  );
}

function CheckpointNode({
  label,
  position,
  index,
  palette,
  motion,
}: {
  label: string;
  position: [number, number, number];
  index: number;
  palette: Palette;
  motion: boolean;
}) {
  const ringRef = useRef<Mesh>(null);
  const plaqueTex = useMemo(() => createCheckpointTexture(label, true, palette), [label, palette]);
  const plinthGeom = useMemo(() => createRoundedSlabGeometry(0.68, 0.16, 0.48, 0.08), []);

  useEffect(() => {
    return () => {
      plaqueTex.dispose();
      plinthGeom.dispose();
    };
  }, [plaqueTex, plinthGeom]);

  useFrame(({ clock }) => {
    if (!ringRef.current) return;
    const mat = ringRef.current.material as MeshStandardMaterial;
    if (!motion) {
      mat.emissiveIntensity = 0.85;
      return;
    }
    const cycle = (clock.getElapsedTime() * 0.7) % 4;
    const dist = Math.abs(cycle - index);
    const active = dist < 0.75 || cycle > 3.2;
    mat.emissiveIntensity = active ? 1.25 : 0.28;
  });

  return (
    <group position={position} rotation={[0.12, -0.22, 0]}>
      <mesh geometry={plinthGeom} castShadow receiveShadow>
        <meshStandardMaterial color={palette.scannerBase} roughness={0.32} metalness={0.3} />
      </mesh>
      <mesh ref={ringRef} position={[0, 0.1, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.24, 0.022, 10, 32]} />
        <meshStandardMaterial
          color={palette.teal}
          emissive={palette.emerald}
          emissiveIntensity={0.85}
        />
      </mesh>
      <mesh position={[0, 0.36, 0.04]}>
        <planeGeometry args={[0.72, 0.36]} />
        <meshBasicMaterial map={plaqueTex} transparent />
      </mesh>
    </group>
  );
}

function ReadinessSeal({ position, palette, motion }: { position: [number, number, number]; palette: Palette; motion: boolean }) {
  const sealRef = useRef<Group>(null);

  useFrame(({ clock }) => {
    if (!sealRef.current || !motion) return;
    const t = clock.getElapsedTime();
    const s = 1 + Math.sin(t * 2.2) * 0.045;
    sealRef.current.scale.set(s, s, s);
  });

  return (
    <group ref={sealRef} position={position} rotation={[0.05, -0.25, 0]}>
      {/* Outer emerald glow ring */}
      <mesh>
        <torusGeometry args={[0.38, 0.035, 16, 48]} />
        <meshStandardMaterial
          color={palette.emerald}
          emissive={palette.emerald}
          emissiveIntensity={0.9}
          roughness={0.2}
        />
      </mesh>
      {/* Inner emerald badge disc */}
      <mesh>
        <cylinderGeometry args={[0.34, 0.34, 0.06, 36]} />
        <meshStandardMaterial
          color={palette.emerald}
          emissive={palette.teal}
          emissiveIntensity={0.45}
          roughness={0.22}
          metalness={0.18}
        />
      </mesh>
      {/* 3D White Checkmark */}
      <group position={[0, 0, 0.045]} rotation={[0, 0, -0.22]}>
        <mesh position={[-0.08, -0.02, 0]} rotation={[0, 0, 0.65]}>
          <boxGeometry args={[0.14, 0.052, 0.04]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
        <mesh position={[0.06, 0.03, 0]} rotation={[0, 0, -0.78]}>
          <boxGeometry args={[0.26, 0.052, 0.04]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
      </group>
    </group>
  );
}

function WorkflowConnections({ palette, motion }: { palette: Palette; motion: boolean }) {
  const paths = useMemo(() => {
    const specs: { pts: [number, number, number][]; color: string; speed: number; offset: number }[] = [
      // PO -> Scanner
      {
        pts: [[-2.05, 0.62, -1.1], [-1.05, 0.42, -0.55], [-0.2, 0.15, -0.08]],
        color: palette.blue,
        speed: 0.42,
        offset: 0.1,
      },
      // Supplier Invoice -> Scanner
      {
        pts: [[-1.65, 0.02, 0.55], [-0.85, -0.02, 0.32], [-0.15, -0.04, 0.05]],
        color: palette.cyan,
        speed: 0.48,
        offset: 0.35,
      },
      // GRN -> Scanner
      {
        pts: [[-2.0, -0.82, 0.35], [-1.05, -0.58, 0.2], [-0.15, -0.35, 0.04]],
        color: palette.teal,
        speed: 0.38,
        offset: 0.6,
      },
      // Delivery Proof -> Scanner
      {
        pts: [[-0.85, -1.08, -0.95], [-0.45, -0.78, -0.48], [-0.08, -0.45, -0.05]],
        color: palette.cyan,
        speed: 0.4,
        offset: 0.85,
      },
      // Scanner -> Checkpoints -> Verified Invoice
      {
        pts: [
          [0.25, -0.15, 0.05],
          [1.0, 0.02, 0.22],
          [1.65, 0.12, 0.32],
          [2.25, 0.22, 0.45],
        ],
        color: palette.emerald,
        speed: 0.44,
        offset: 0.2,
      },
    ];

    return specs.map((spec) => {
      const curve = new CatmullRomCurve3(spec.pts.map((p) => new Vector3(...p)));
      const tube = new TubeGeometry(curve, 36, 0.016, 8, false);
      return { ...spec, curve, tube };
    });
  }, [palette]);

  const particleRefs = useRef<(Mesh | null)[]>([]);

  useEffect(() => {
    return () => {
      paths.forEach((p) => p.tube.dispose());
    };
  }, [paths]);

  useFrame(({ clock }) => {
    if (!motion) return;
    const t = clock.getElapsedTime();
    paths.forEach((p, idx) => {
      const mesh = particleRefs.current[idx];
      if (!mesh) return;
      const u = (t * p.speed + p.offset) % 1;
      const pos = p.curve.getPointAt(u);
      mesh.position.copy(pos);
    });
  });

  return (
    <group>
      {paths.map((p, idx) => (
        <group key={idx}>
          <mesh geometry={p.tube}>
            <meshBasicMaterial color={p.color} transparent opacity={0.62} />
          </mesh>
          <mesh
            ref={(el) => {
              particleRefs.current[idx] = el;
            }}
          >
            <sphereGeometry args={[0.048, 12, 12]} />
            <meshBasicMaterial color={p.color} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function PipelineScene({
  palette,
  motion,
  pointer,
}: {
  palette: Palette;
  motion: boolean;
  pointer: Vector2;
}) {
  const rootRef = useRef<Group>(null);
  const { invalidate } = useThree();

  useFrame((_, delta) => {
    if (!rootRef.current) return;
    const targetRx = 0.12 - pointer.y * 0.08;
    const targetRy = -0.14 + pointer.x * 0.14;
    const step = Math.min(delta, 0.05);
    rootRef.current.rotation.x = MathUtils.damp(rootRef.current.rotation.x, targetRx, 5, step);
    rootRef.current.rotation.y = MathUtils.damp(rootRef.current.rotation.y, targetRy, 5, step);
    if (motion) invalidate();
  });

  return (
    <>
      <ambientLight intensity={palette.ambientIntensity} />
      <directionalLight position={[-4, 6, 6]} intensity={palette.keyIntensity} color="#ffffff" castShadow />
      <directionalLight position={[4, 3, 2]} intensity={0.75} color={palette.cyan} />
      <pointLight position={[0.1, 0.8, 1.8]} intensity={4.5} distance={8} color={palette.blue} />

      <group ref={rootRef} position={[0, 0.05, 0]}>
        {/* Subtle isometric architectural floor grid */}
        <gridHelper
          args={[14, 24, palette.gridMain, palette.gridSub]}
          position={[0, -1.55, -0.2]}
          rotation={[0, 0.25, 0]}
        />

        {/* 1. Purchase Order (positioned behind Invoice) */}
        <DocumentSlab
          position={[-2.25, 0.65, -1.25]}
          rotation={[0.04, 0.22, -0.02]}
          size={[1.22, 1.56, 0.08]}
          title="PO-101"
          subtitle="Purchase Order"
          accent={palette.blue}
          rows={4}
          palette={palette}
          floatPhase={0.4}
          motion={motion}
        />

        {/* 2. Floating Supplier Invoice Document (front-left) */}
        <DocumentSlab
          position={[-1.78, 0.05, 0.58]}
          rotation={[0.05, 0.26, -0.01]}
          size={[1.32, 1.68, 0.09]}
          title="INVOICE"
          subtitle="INV-2026-104"
          accent={palette.cyan}
          rows={4}
          palette={palette}
          floatPhase={1.5}
          motion={motion}
          enterOffset={-0.35}
        />

        {/* 3a. Goods Receipt Note (GRN) */}
        <DocumentSlab
          position={[-2.15, -0.92, 0.35]}
          rotation={[0.08, 0.24, 0.02]}
          size={[0.92, 1.12, 0.07]}
          title="GRN-101"
          subtitle="Goods Receipt"
          accent={palette.teal}
          rows={3}
          palette={palette}
          floatPhase={2.6}
          floatAmp={0.04}
          motion={motion}
        />

        {/* 3b. Delivery Proof */}
        <DocumentSlab
          position={[-0.9, -1.14, -1.05]}
          rotation={[0.06, 0.18, 0.01]}
          size={[0.88, 1.06, 0.07]}
          title="POD"
          subtitle="Delivery Proof"
          accent={palette.blue}
          rows={3}
          palette={palette}
          floatPhase={3.4}
          floatAmp={0.04}
          motion={motion}
        />

        {/* 4. Central Invoice Verification Scanner */}
        <VerificationScanner palette={palette} motion={motion} />

        {/* 5. Animated Visual Connectors + Traveling Particles */}
        <WorkflowConnections palette={palette} motion={motion} />

        {/* 6. Sequential Verification Checkpoints */}
        <CheckpointNode label="PRICE" position={[0.95, 0.55, 0.15]} index={0} palette={palette} motion={motion} />
        <CheckpointNode label="QTY" position={[1.45, 0.02, 0.25]} index={1} palette={palette} motion={motion} />
        <CheckpointNode label="TAX" position={[0.98, -0.56, 0.35]} index={2} palette={palette} motion={motion} />
        <CheckpointNode label="DOCS" position={[1.52, -0.82, -0.15]} index={3} palette={palette} motion={motion} />

        {/* 7. Final Verified Invoice with Green Readiness Seal */}
        <DocumentSlab
          position={[2.45, 0.22, 0.45]}
          rotation={[0.04, -0.24, 0.01]}
          size={[1.34, 1.72, 0.095]}
          title="VERIFIED"
          subtitle="Certificate Ready"
          accent={palette.emerald}
          rows={4}
          verified
          palette={palette}
          floatPhase={4.2}
          motion={motion}
        />
        <ReadinessSeal position={[2.98, 0.88, 0.65]} palette={palette} motion={motion} />
      </group>
    </>
  );
}

class PipelineFallbackBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <PipelineStaticFallback /> : this.props.children;
  }
}

function PipelineStaticFallback() {
  return (
    <div className="login-pipeline-fallback" aria-hidden="true">
      <div className="fallback-doc fallback-po">
        <span>PO-101</span>
      </div>
      <div className="fallback-doc fallback-inv">
        <span>INVOICE</span>
      </div>
      <div className="fallback-scanner">
        <span>SCANNER</span>
      </div>
      <div className="fallback-doc fallback-verified">
        <span>VERIFIED</span>
      </div>
    </div>
  );
}

export function InvoicePipelineHero() {
  const reducedMotion = useReducedMotion();
  const { theme } = useTheme();
  const pointer = useMemo(() => new Vector2(0, 0), []);
  const wake = useRef<() => void>(() => undefined);
  const palette = PALETTES[theme];

  return (
    <div
      className="login-network"
      aria-hidden="true"
      data-scene-theme={theme}
      onPointerMove={(event) => {
        if (reducedMotion || event.pointerType === "touch") return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        pointer.set(
          ((event.clientX - rect.left) / rect.width) * 2 - 1,
          ((event.clientY - rect.top) / rect.height) * 2 - 1,
        );
        wake.current();
      }}
      onPointerLeave={() => {
        pointer.set(0, 0);
        wake.current();
      }}
    >
      <PipelineFallbackBoundary>
        <Canvas
          shadows
          dpr={[1, 1.75]}
          frameloop={reducedMotion ? "demand" : "always"}
          camera={{ position: [0, 0.45, 7.6], fov: 36, near: 0.1, far: 40 }}
          onCreated={({ gl, invalidate }) => {
            gl.setClearColor(new Color(palette.bg), 0);
            wake.current = invalidate;
          }}
          fallback={<PipelineStaticFallback />}
        >
          <PipelineScene palette={palette} motion={!reducedMotion} pointer={pointer} />
        </Canvas>
      </PipelineFallbackBoundary>
    </div>
  );
}

