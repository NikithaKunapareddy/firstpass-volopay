"use client";

import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useReducedMotion } from "framer-motion";
import {
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  ExtrudeGeometry,
  Group,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  PMREMGenerator,
  Shape,
  SRGBColorSpace,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { Check, FileCheck2, ShieldCheck } from "lucide-react";
import { useTheme } from "@/lib/theme";

type ThemeMode = "light" | "dark";

interface Palette {
  bg: string;
  pedestalTop: string;
  pedestalRim: string;
  docBody: string;
  docSide: string;
  docShadow: string;
  hubChassis: string;
  hubMetal: string;
  hubGlow: string;
  blue: string;
  cyan: string;
  teal: string;
  tealDeep: string;
  ambientIntensity: number;
  keyIntensity: number;
  envIntensity: number;
}

const PALETTES: Record<ThemeMode, Palette> = {
  dark: {
    bg: "#081226",
    pedestalTop: "#0f2042",
    pedestalRim: "#254987",
    docBody: "#f8fafc",
    docSide: "#cbd5e1",
    docShadow: "#020612",
    hubChassis: "#0d1b36",
    hubMetal: "#7c9bd1",
    hubGlow: "#38bdf8",
    blue: "#3b82f6",
    cyan: "#38bdf8",
    teal: "#14b8a6",
    tealDeep: "#0f766e",
    ambientIntensity: 0.72,
    keyIntensity: 2.0,
    envIntensity: 0.65,
  },
  light: {
    bg: "#e9f2ff",
    pedestalTop: "#dceafe",
    pedestalRim: "#93c5fd",
    docBody: "#ffffff",
    docSide: "#cbd5e1",
    docShadow: "#648bc4",
    hubChassis: "#1e3a6d",
    hubMetal: "#94b4e2",
    hubGlow: "#0ea5e9",
    blue: "#2563eb",
    cyan: "#0284c7",
    teal: "#0d9488",
    tealDeep: "#115e59",
    ambientIntensity: 0.92,
    keyIntensity: 1.75,
    envIntensity: 0.55,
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
    bevelThickness: 0.016,
    bevelSize: 0.016,
    bevelSegments: 4,
  });
  geom.center();
  return geom;
}

interface DocVisualSpec {
  badge: string;
  docNumber: string;
  party: string;
  accent: string;
  tintBg: string;
  amount: string;
  statusText: string;
  verified?: boolean;
}

function createRealisticDocTexture(spec: DocVisualSpec): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 980;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    // Crisp paper surface
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Top accent bar
    ctx.fillStyle = spec.accent;
    ctx.fillRect(0, 0, canvas.width, 22);

    // Badge pill
    ctx.fillStyle = spec.accent;
    ctx.beginPath();
    ctx.roundRect(54, 62, 240, 52, 12);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.font = "800 26px Inter, system-ui, sans-serif";
    ctx.fillText(spec.badge, 76, 97);

    // Document number (top right)
    ctx.fillStyle = "#0f172a";
    ctx.font = "700 28px Inter, system-ui, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(spec.docNumber, 714, 98);
    ctx.textAlign = "left";

    // Party / Vendor row
    ctx.fillStyle = "#475569";
    ctx.font = "600 24px Inter, system-ui, sans-serif";
    ctx.fillText(spec.party, 54, 162);

    // Subtle divider
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(54, 194, 660, 3);

    // Table header
    ctx.fillStyle = "#f8fafc";
    ctx.beginPath();
    ctx.roundRect(54, 222, 660, 54, 10);
    ctx.fill();

    ctx.fillStyle = "#64748b";
    ctx.font = "700 18px Inter, system-ui, sans-serif";
    ctx.fillText("LINE ITEM", 78, 256);
    ctx.fillText("QTY", 430, 256);
    ctx.textAlign = "right";
    ctx.fillText("AMOUNT", 690, 256);
    ctx.textAlign = "left";

    // 4 clean realistic line items
    const rows = [
      { w: 230, qty: "120", amt: "₹96,000" },
      { w: 190, qty: "85", amt: "₹68,000" },
      { w: 250, qty: "40", amt: "₹44,000" },
      { w: 170, qty: "18%", amt: "₹37,000" },
    ];
    rows.forEach((row, i) => {
      const y = 300 + i * 102;
      ctx.fillStyle = i % 2 === 0 ? "#f8fafc" : "#ffffff";
      ctx.beginPath();
      ctx.roundRect(54, y, 660, 82, 12);
      ctx.fill();
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 2;
      ctx.stroke();

      // Status dot
      ctx.fillStyle = spec.verified ? "#0d9488" : spec.accent;
      ctx.beginPath();
      ctx.arc(84, y + 41, 8, 0, Math.PI * 2);
      ctx.fill();

      // Item bar
      ctx.fillStyle = "#94a3b8";
      ctx.beginPath();
      ctx.roundRect(112, y + 32, row.w, 18, 9);
      ctx.fill();

      // Qty
      ctx.fillStyle = "#334155";
      ctx.font = "600 22px Inter, system-ui, sans-serif";
      ctx.fillText(row.qty, 430, y + 49);

      // Amount pill
      ctx.fillStyle = spec.tintBg;
      ctx.beginPath();
      ctx.roundRect(542, y + 18, 150, 46, 10);
      ctx.fill();

      ctx.fillStyle = "#0f172a";
      ctx.font = "700 22px Inter, system-ui, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(row.amt, 676, y + 49);
      ctx.textAlign = "left";
    });

    // Bottom Total & Status card
    ctx.fillStyle = spec.tintBg;
    ctx.beginPath();
    ctx.roundRect(54, 756, 660, 152, 18);
    ctx.fill();

    ctx.fillStyle = spec.accent;
    ctx.font = "700 22px Inter, system-ui, sans-serif";
    ctx.fillText(spec.statusText, 84, 808);

    ctx.fillStyle = "#0f172a";
    ctx.font = "800 44px Inter, system-ui, sans-serif";
    ctx.fillText(spec.amount, 84, 868);

    if (spec.verified) {
      ctx.fillStyle = "#0d9488";
      ctx.beginPath();
      ctx.roundRect(500, 796, 184, 54, 14);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = "800 22px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("VERIFIED", 592, 831);
      ctx.textAlign = "left";
    }
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function SceneEnvironment({ intensity }: { intensity: number }) {
  const { gl, scene, invalidate } = useThree();
  useEffect(() => {
    const room = new RoomEnvironment();
    const generator = new PMREMGenerator(gl);
    const env = generator.fromScene(room, 0.045);
    const prev = scene.environment;
    scene.environment = env.texture;
    scene.environmentIntensity = intensity;
    room.dispose();
    generator.dispose();
    invalidate();
    return () => {
      scene.environment = prev;
      env.dispose();
    };
  }, [gl, scene, invalidate, intensity]);
  return null;
}

function IsometricPedestal({
  position,
  size,
  palette,
}: {
  position: [number, number, number];
  size: [number, number];
  palette: Palette;
}) {
  const [w, d] = size;
  const geom = useMemo(() => createRoundedSlabGeometry(w, 0.14, d, 0.18), [w, d]);
  useEffect(() => () => geom.dispose(), [geom]);

  return (
    <group position={position}>
      <mesh geometry={geom} receiveShadow castShadow>
        <meshPhysicalMaterial
          color={palette.pedestalTop}
          roughness={0.35}
          metalness={0.2}
          clearcoat={0.5}
          clearcoatRoughness={0.25}
        />
      </mesh>
      {/* Subtle perimeter accent rim */}
      <mesh position={[0, 0.072, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w * 0.94, d * 0.94]} />
        <meshBasicMaterial color={palette.pedestalRim} transparent opacity={0.14} />
      </mesh>
    </group>
  );
}

interface DocumentSlabProps {
  position: [number, number, number];
  rotation: [number, number, number];
  size: [number, number, number];
  spec: DocVisualSpec;
  scanBeam?: boolean;
  palette: Palette;
  floatPhase: number;
  floatAmp?: number;
  motion: boolean;
}

function DocumentSlab({
  position,
  rotation,
  size,
  spec,
  scanBeam = false,
  palette,
  floatPhase,
  floatAmp = 0.04,
  motion,
}: DocumentSlabProps) {
  const groupRef = useRef<Group>(null);
  const beamRef = useRef<Mesh>(null);
  const [w, h, d] = size;

  const slabGeom = useMemo(() => createRoundedSlabGeometry(w, h, d, 0.08), [w, h, d]);
  const docTex = useMemo(() => createRealisticDocTexture(spec), [spec]);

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
    const dy = Math.sin(t * 1.0 + floatPhase) * floatAmp;
    groupRef.current.position.set(position[0], position[1] + dy, position[2]);

    if (beamRef.current && scanBeam) {
      beamRef.current.position.y = Math.sin(t * 1.5) * (h * 0.36);
    }
  });

  return (
    <group ref={groupRef} position={position} rotation={rotation}>
      {/* Realistic 3D beveled document body */}
      <mesh geometry={slabGeom} castShadow receiveShadow>
        <meshStandardMaterial color={palette.docSide} roughness={0.35} metalness={0.05} />
      </mesh>

      {/* PBR-lit crisp document front face */}
      <mesh position={[0, 0, d / 2 + 0.019]} receiveShadow>
        <planeGeometry args={[w * 0.93, h * 0.93]} />
        <meshStandardMaterial map={docTex} roughness={0.5} metalness={0.0} />
      </mesh>

      {/* Smooth cyan scan beam gliding across the Supplier Invoice */}
      {scanBeam && (
        <mesh ref={beamRef} position={[0, 0, d / 2 + 0.032]}>
          <boxGeometry args={[w * 0.95, 0.042, 0.015]} />
          <meshBasicMaterial color={palette.cyan} transparent opacity={0.85} />
        </mesh>
      )}
    </group>
  );
}

/**
 * Sleek anodized-aluminum & smoked-glass Validation Engine module (no mechanical gate).
 */
function ValidationEngineHub({ palette, motion }: { palette: Palette; motion: boolean }) {
  const hubRef = useRef<Group>(null);
  const pulseRef = useRef<Mesh>(null);
  const chassisGeom = useMemo(() => createRoundedSlabGeometry(1.18, 0.32, 1.18, 0.16), []);
  const glassGeom = useMemo(() => createRoundedSlabGeometry(0.92, 0.08, 0.92, 0.12), []);

  useEffect(() => {
    return () => {
      chassisGeom.dispose();
      glassGeom.dispose();
    };
  }, [chassisGeom, glassGeom]);

  useFrame(({ clock }) => {
    if (!motion) return;
    const t = clock.getElapsedTime();
    if (hubRef.current) {
      hubRef.current.position.y = -0.15 + Math.sin(t * 1.1 + 1.0) * 0.045;
    }
    if (pulseRef.current) {
      const mat = pulseRef.current.material as MeshStandardMaterial;
      mat.emissiveIntensity = 0.55 + Math.sin(t * 2.4) * 0.25;
    }
  });

  return (
    <group ref={hubRef} position={[0.05, -0.15, 0.05]}>
      {/* Anodized metallic chassis */}
      <mesh geometry={chassisGeom} castShadow receiveShadow>
        <meshStandardMaterial color={palette.hubChassis} roughness={0.28} metalness={0.55} />
      </mesh>

      {/* Recessed glowing optical verification core */}
      <mesh ref={pulseRef} position={[0, 0.18, 0]}>
        <boxGeometry args={[0.72, 0.06, 0.72]} />
        <meshStandardMaterial
          color={palette.blue}
          emissive={palette.hubGlow}
          emissiveIntensity={0.65}
          roughness={0.2}
        />
      </mesh>

      {/* Translucent top glass lens */}
      <mesh geometry={glassGeom} position={[0, 0.25, 0]} castShadow>
        <meshPhysicalMaterial
          color={palette.hubMetal}
          roughness={0.1}
          metalness={0.1}
          transmission={0.55}
          thickness={0.3}
          clearcoat={1}
          transparent
          opacity={0.78}
        />
      </mesh>

      {/* 4 sequential status LED bars on top */}
      {[-0.24, -0.08, 0.08, 0.24].map((x, idx) => (
        <mesh key={idx} position={[x, 0.305, 0]}>
          <boxGeometry args={[0.09, 0.02, 0.44]} />
          <meshBasicMaterial color={idx === 3 ? palette.teal : palette.cyan} />
        </mesh>
      ))}
    </group>
  );
}

function TealVerificationSeal({
  position,
  palette,
  motion,
}: {
  position: [number, number, number];
  palette: Palette;
  motion: boolean;
}) {
  const sealRef = useRef<Group>(null);

  useFrame(({ clock }) => {
    if (!sealRef.current || !motion) return;
    const t = clock.getElapsedTime();
    const s = 1 + Math.sin(t * 2.0) * 0.035;
    sealRef.current.scale.set(s, s, s);
    sealRef.current.position.y = position[1] + Math.sin(t * 1.0 + 3.0) * 0.04;
  });

  return (
    <group ref={sealRef} position={position} rotation={[0, -0.18, 0]}>
      {/* Brushed outer metallic bezel */}
      <mesh>
        <torusGeometry args={[0.32, 0.032, 16, 48]} />
        <meshStandardMaterial color={palette.teal} roughness={0.25} metalness={0.35} />
      </mesh>
      {/* Rich teal inner disc (no blown-out emissive) */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.29, 0.29, 0.07, 40]} />
        <meshStandardMaterial
          color={palette.tealDeep}
          emissive={palette.teal}
          emissiveIntensity={0.22}
          roughness={0.3}
          metalness={0.12}
        />
      </mesh>
      {/* Crisp centered white checkmark */}
      <group position={[0, 0, 0.05]}>
        <mesh position={[-0.065, -0.025, 0]} rotation={[0, 0, -0.75]}>
          <boxGeometry args={[0.12, 0.046, 0.03]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
        <mesh position={[0.055, 0.025, 0]} rotation={[0, 0, 0.78]}>
          <boxGeometry args={[0.22, 0.046, 0.03]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
      </group>
    </group>
  );
}

function WorkflowConnections({ palette, motion }: { palette: Palette; motion: boolean }) {
  const paths = useMemo(() => {
    const specs: { pts: [number, number, number][]; color: string; speed: number; offset: number }[] = [
      // Purchase Order -> Validation Hub
      {
        pts: [[-1.65, 0.35, -0.65], [-0.85, 0.22, -0.32], [-0.35, 0.02, 0.0]],
        color: palette.blue,
        speed: 0.42,
        offset: 0.0,
      },
      // Supplier Invoice -> Validation Hub
      {
        pts: [[-1.35, 0.08, 0.62], [-0.72, 0.04, 0.35], [-0.35, -0.02, 0.08]],
        color: palette.cyan,
        speed: 0.48,
        offset: 0.28,
      },
      // GRN / Delivery -> Validation Hub
      {
        pts: [[-1.75, -0.35, 0.95], [-0.92, -0.22, 0.52], [-0.35, -0.08, 0.12]],
        color: palette.blue,
        speed: 0.4,
        offset: 0.55,
      },
      // Validation Hub -> Verified Invoice
      {
        pts: [[0.48, -0.02, 0.05], [1.15, 0.16, 0.18], [1.72, 0.18, 0.25]],
        color: palette.teal,
        speed: 0.46,
        offset: 0.75,
      },
    ];

    return specs.map((spec) => {
      const curve = new CatmullRomCurve3(spec.pts.map((p) => new Vector3(...p)));
      const tube = new TubeGeometry(curve, 44, 0.017, 10, false);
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
            <meshBasicMaterial color={p.color} transparent opacity={0.72} />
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

  const poSpec = useMemo<DocVisualSpec>(
    () => ({
      badge: "PURCHASE ORDER",
      docNumber: "PO-101",
      party: "Meridian Industrial",
      accent: palette.blue,
      tintBg: "#eff6ff",
      amount: "₹2,45,000",
      statusText: "APPROVED PO · 30D",
    }),
    [palette.blue],
  );

  const invSpec = useMemo<DocVisualSpec>(
    () => ({
      badge: "SUPPLIER INVOICE",
      docNumber: "INV-104",
      party: "Northstar Components",
      accent: palette.cyan,
      tintBg: "#f0f9ff",
      amount: "₹2,45,000",
      statusText: "MATCHING PO-101",
    }),
    [palette.cyan],
  );

  const grnSpec = useMemo<DocVisualSpec>(
    () => ({
      badge: "GOODS RECEIPT",
      docNumber: "GRN-101",
      party: "Accepted Qty: 245",
      accent: palette.teal,
      tintBg: "#f0fdfa",
      amount: "100% RCVD",
      statusText: "DELIVERY PROOF ATTACHED",
    }),
    [palette.teal],
  );

  const verifiedSpec = useMemo<DocVisualSpec>(
    () => ({
      badge: "SUPPLIER INVOICE",
      docNumber: "INV-104",
      party: "Meridian Industrial",
      accent: palette.teal,
      tintBg: "#f0fdfa",
      amount: "₹2,45,000",
      statusText: "READY FOR SUBMISSION",
      verified: true,
    }),
    [palette.teal],
  );

  useFrame((_, delta) => {
    if (!rootRef.current) return;
    // True 3/4 isometric stage tilt + gentle pointer parallax
    const targetRx = 0.24 - pointer.y * 0.06;
    const targetRy = -0.18 + pointer.x * 0.1;
    const step = Math.min(delta, 0.05);
    rootRef.current.rotation.x = MathUtils.damp(rootRef.current.rotation.x, targetRx, 5, step);
    rootRef.current.rotation.y = MathUtils.damp(rootRef.current.rotation.y, targetRy, 5, step);
    if (motion) invalidate();
  });

  return (
    <>
      <SceneEnvironment intensity={palette.envIntensity} />
      <ambientLight intensity={palette.ambientIntensity} />
      <directionalLight position={[-4, 7, 6]} intensity={palette.keyIntensity} color="#ffffff" castShadow />
      <directionalLight position={[5, 4, 3]} intensity={0.65} color={palette.cyan} />

      <group ref={rootRef} position={[0, 0.12, 0]} rotation={[0.24, -0.18, 0]}>
        {/* Subtle 3D architectural pedestals anchoring each workflow stage */}
        <IsometricPedestal position={[-2.0, -1.05, 0.15]} size={[2.55, 2.5]} palette={palette} />
        <IsometricPedestal position={[0.05, -0.68, 0.05]} size={[1.55, 1.55]} palette={palette} />
        <IsometricPedestal position={[2.25, -0.95, 0.25]} size={[2.1, 2.0]} palette={palette} />

        {/* LEFT STAGE: Fanned Isometric Cascade (PO back-left, Invoice prominent front, GRN/POD lower-left) */}
        <DocumentSlab
          position={[-2.48, 0.52, -0.68]}
          rotation={[-0.08, 0.28, -0.02]}
          size={[1.48, 1.9, 0.095]}
          spec={poSpec}
          palette={palette}
          floatPhase={0.3}
          motion={motion}
        />

        <DocumentSlab
          position={[-1.72, 0.22, 0.42]}
          rotation={[-0.06, 0.24, 0.0]}
          size={[1.64, 2.1, 0.105]}
          spec={invSpec}
          scanBeam
          palette={palette}
          floatPhase={1.4}
          motion={motion}
        />

        <DocumentSlab
          position={[-2.42, -0.35, 0.92]}
          rotation={[-0.1, 0.32, 0.02]}
          size={[1.08, 1.38, 0.08]}
          spec={grnSpec}
          palette={palette}
          floatPhase={2.5}
          floatAmp={0.032}
          motion={motion}
        />

        {/* CENTER STAGE: Floating Financial Validation Engine */}
        <ValidationEngineHub palette={palette} motion={motion} />

        {/* CURVED ANIMATED CONNECTION PATHS */}
        <WorkflowConnections palette={palette} motion={motion} />

        {/* RIGHT STAGE: Final Verified Invoice + Teal Verification Seal */}
        <DocumentSlab
          position={[2.22, 0.24, 0.28]}
          rotation={[-0.06, -0.22, 0.01]}
          size={[1.64, 2.1, 0.105]}
          spec={verifiedSpec}
          palette={palette}
          floatPhase={3.0}
          motion={motion}
        />
        <TealVerificationSeal position={[2.82, 1.05, 0.56]} palette={palette} motion={motion} />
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
        <span>INV-104</span>
      </div>
      <div className="fallback-scanner">
        <span>ENGINE</span>
      </div>
      <div className="fallback-doc fallback-verified">
        <span>VERIFIED</span>
      </div>
    </div>
  );
}

const VALIDATION_INDICATORS = ["PRICE", "QUANTITY", "TAX", "DOCUMENTS"] as const;

export function InvoicePipelineHero() {
  const reducedMotion = useReducedMotion();
  const { theme } = useTheme();
  const pointer = useMemo(() => new Vector2(0, 0), []);
  const wake = useRef<() => void>(() => undefined);
  const palette = PALETTES[theme];
  const [activeCheck, setActiveCheck] = useState(0);

  useEffect(() => {
    if (reducedMotion) return;
    const timer = window.setInterval(() => {
      setActiveCheck((prev) => (prev + 1) % VALIDATION_INDICATORS.length);
    }, 1250);
    return () => window.clearInterval(timer);
  }, [reducedMotion]);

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
          dpr={[1, 2]}
          frameloop={reducedMotion ? "demand" : "always"}
          camera={{ position: [0, 1.55, 7.6], fov: 33, near: 0.1, far: 40 }}
          onCreated={({ gl, invalidate }) => {
            gl.setClearColor(new Color(palette.bg), 0);
            wake.current = invalidate;
          }}
          fallback={<PipelineStaticFallback />}
        >
          <PipelineScene palette={palette} motion={!reducedMotion} pointer={pointer} />
        </Canvas>
      </PipelineFallbackBoundary>

      <div className="pipeline-hud">
        <div className="pipeline-stage-labels">
          <span className="pipeline-stage-tag">
            <FileCheck2 className="h-3.5 w-3.5 text-sky-500" />
            Invoice · PO · GRN
          </span>
          <span className="pipeline-stage-tag pipeline-stage-center">
            <ShieldCheck className="h-3.5 w-3.5 text-blue-500" />
            Validation Engine
          </span>
          <span className="pipeline-stage-tag pipeline-stage-verified">
            <Check className="h-3.5 w-3.5 text-teal-500" />
            Verified · Ready
          </span>
        </div>

        <div className="pipeline-indicators">
          {VALIDATION_INDICATORS.map((label, idx) => {
            const isActive = reducedMotion || idx <= activeCheck;
            return (
              <span
                key={label}
                className={`pipeline-indicator-pill ${isActive ? "is-active" : ""}`}
              >
                <span className="pipeline-indicator-dot" />
                {label}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
