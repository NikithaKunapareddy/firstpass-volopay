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
  gridMain: string;
  gridSub: string;
  docSurface: string;
  docEdge: string;
  docShadow: string;
  enginePlate: string;
  engineTrim: string;
  engineGlass: string;
  blue: string;
  cyan: string;
  teal: string;
  ambientIntensity: number;
  keyIntensity: number;
}

const PALETTES: Record<ThemeMode, Palette> = {
  dark: {
    bg: "#081226",
    gridMain: "#24437a",
    gridSub: "#152a50",
    docSurface: "#ffffff",
    docEdge: "#dbeafe",
    docShadow: "#020612",
    enginePlate: "#11284d",
    engineTrim: "#3b82f6",
    engineGlass: "#38bdf8",
    blue: "#3b82f6",
    cyan: "#38bdf8",
    teal: "#14b8a6",
    ambientIntensity: 0.95,
    keyIntensity: 2.2,
  },
  light: {
    bg: "#e9f2ff",
    gridMain: "#94b8e8",
    gridSub: "#c6dcf8",
    docSurface: "#ffffff",
    docEdge: "#e0ecff",
    docShadow: "#8fb4e6",
    enginePlate: "#dbeafe",
    engineTrim: "#0284c7",
    engineGlass: "#38bdf8",
    blue: "#0284c7",
    cyan: "#06b6d4",
    teal: "#0d9488",
    ambientIntensity: 1.25,
    keyIntensity: 1.9,
  },
};

function createRoundedSlabGeometry(width: number, height: number, depth: number, radius = 0.09): ExtrudeGeometry {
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
    bevelThickness: 0.018,
    bevelSize: 0.018,
    bevelSegments: 4,
  });
  geom.center();
  return geom;
}

/**
 * Clean, bold geometric document surface without tiny illegible text.
 * Uses structured blocks, header pill, line-item bars, and total summary bar.
 */
function createCleanDocTexture(
  accentHex: string,
  secondaryHex: string,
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

    // Top accent strip
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 0, canvas.width, 18);

    // Header badge block (bold & readable at distance)
    ctx.fillStyle = accentHex;
    ctx.beginPath();
    ctx.roundRect(42, 50, 176, 36, 10);
    ctx.fill();

    // Header metadata blocks
    ctx.fillStyle = "#e2e8f0";
    ctx.beginPath();
    ctx.roundRect(42, 108, 240, 18, 8);
    ctx.fill();
    ctx.fillStyle = "#cbd5e1";
    ctx.beginPath();
    ctx.roundRect(356, 54, 114, 28, 8);
    ctx.fill();

    // Divider
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(42, 150, 428, 3);

    // Structured line-item rows
    for (let i = 0; i < rows; i++) {
      const y = 182 + i * 82;
      ctx.fillStyle = i % 2 === 0 ? "#f1f5f9" : "#f8fafc";
      ctx.beginPath();
      ctx.roundRect(42, y, 428, 58, 12);
      ctx.fill();

      // Status dot
      ctx.fillStyle = verified ? secondaryHex : accentHex;
      ctx.beginPath();
      ctx.arc(72, y + 29, 8, 0, Math.PI * 2);
      ctx.fill();

      // Line description bar
      ctx.fillStyle = "#94a3b8";
      ctx.beginPath();
      ctx.roundRect(100, y + 21, 180 - (i % 2) * 36, 16, 8);
      ctx.fill();

      // Amount pill
      ctx.fillStyle = verified ? "#ccfbf1" : "#dbeafe";
      ctx.beginPath();
      ctx.roundRect(352, y + 15, 96, 28, 8);
      ctx.fill();
    }

    // Bottom total summary bar
    ctx.fillStyle = verified ? "#f0fdfa" : "#eff6ff";
    ctx.beginPath();
    ctx.roundRect(42, 554, 428, 64, 14);
    ctx.fill();

    ctx.fillStyle = verified ? secondaryHex : accentHex;
    ctx.beginPath();
    ctx.roundRect(62, 574, 148, 24, 8);
    ctx.fill();

    ctx.fillStyle = verified ? "#99f6e4" : "#bfdbfe";
    ctx.beginPath();
    ctx.roundRect(336, 574, 112, 24, 8);
    ctx.fill();
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function SceneEnvironment() {
  const { gl, scene, invalidate } = useThree();
  useEffect(() => {
    const room = new RoomEnvironment();
    const generator = new PMREMGenerator(gl);
    const env = generator.fromScene(room, 0.04);
    const prev = scene.environment;
    scene.environment = env.texture;
    room.dispose();
    generator.dispose();
    invalidate();
    return () => {
      scene.environment = prev;
      env.dispose();
    };
  }, [gl, scene, invalidate]);
  return null;
}

interface DocumentSlabProps {
  position: [number, number, number];
  rotation: [number, number, number];
  size: [number, number, number];
  accent: string;
  secondary: string;
  rows: number;
  verified?: boolean;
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
  accent,
  secondary,
  rows,
  verified = false,
  scanBeam = false,
  palette,
  floatPhase,
  floatAmp = 0.055,
  motion,
}: DocumentSlabProps) {
  const groupRef = useRef<Group>(null);
  const beamRef = useRef<Mesh>(null);
  const [w, h, d] = size;

  const slabGeom = useMemo(() => createRoundedSlabGeometry(w, h, d, 0.09), [w, h, d]);
  const docTex = useMemo(
    () => createCleanDocTexture(accent, secondary, rows, verified),
    [accent, secondary, rows, verified],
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
    const dy = Math.sin(t * 1.05 + floatPhase) * floatAmp;
    groupRef.current.position.set(position[0], position[1] + dy, position[2]);

    if (beamRef.current && scanBeam) {
      // Smooth vertical scan sweep across the Supplier Invoice
      beamRef.current.position.y = Math.sin(t * 1.6) * (h * 0.38);
    }
  });

  return (
    <group ref={groupRef} position={position} rotation={rotation}>
      <mesh geometry={slabGeom} castShadow receiveShadow>
        <meshPhysicalMaterial
          color={palette.docEdge}
          roughness={0.28}
          metalness={0.05}
          clearcoat={0.45}
          clearcoatRoughness={0.2}
        />
      </mesh>
      <mesh position={[0, 0, d / 2 + 0.02]}>
        <planeGeometry args={[w * 0.92, h * 0.92]} />
        <meshBasicMaterial map={docTex} />
      </mesh>

      {/* Sophisticated scan light bar travelling across the invoice */}
      {scanBeam && (
        <mesh ref={beamRef} position={[0, 0, d / 2 + 0.035]}>
          <boxGeometry args={[w * 0.94, 0.045, 0.02]} />
          <meshBasicMaterial color={palette.cyan} transparent opacity={0.85} />
        </mesh>
      )}

      {/* Soft ground shadow plate */}
      <mesh position={[0.04, -h / 2 - 0.16, -0.04]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w * 0.9, 0.45]} />
        <meshBasicMaterial color={palette.docShadow} transparent opacity={0.14} depthWrite={false} />
      </mesh>
    </group>
  );
}

/**
 * Elegant floating financial verification mechanism (replaces mechanical gate).
 */
function FloatingValidationEngine({ palette, motion }: { palette: Palette; motion: boolean }) {
  const engineRef = useRef<Group>(null);
  const coreRef = useRef<Mesh>(null);
  const outerGeom = useMemo(() => createRoundedSlabGeometry(1.38, 1.56, 0.12, 0.16), []);
  const innerGeom = useMemo(() => createRoundedSlabGeometry(0.92, 1.08, 0.16, 0.12), []);

  useEffect(() => {
    return () => {
      outerGeom.dispose();
      innerGeom.dispose();
    };
  }, [outerGeom, innerGeom]);

  useFrame(({ clock }) => {
    if (!motion) return;
    const t = clock.getElapsedTime();
    if (engineRef.current) {
      engineRef.current.position.y = 0.04 + Math.sin(t * 1.1 + 0.8) * 0.06;
    }
    if (coreRef.current) {
      const mat = coreRef.current.material as MeshStandardMaterial;
      mat.emissiveIntensity = 0.45 + Math.sin(t * 2.2) * 0.2;
    }
  });

  return (
    <group ref={engineRef} position={[0.1, 0.04, 0.05]} rotation={[0.06, -0.14, 0]}>
      {/* Frosted glass verification plate */}
      <mesh geometry={outerGeom} castShadow receiveShadow>
        <meshPhysicalMaterial
          color={palette.enginePlate}
          roughness={0.15}
          metalness={0.15}
          transmission={0.35}
          thickness={0.4}
          clearcoat={0.9}
          transparent
          opacity={0.92}
        />
      </mesh>

      {/* Luminous verification core */}
      <mesh ref={coreRef} geometry={innerGeom} position={[0, 0, 0.02]}>
        <meshStandardMaterial
          color={palette.engineTrim}
          emissive={palette.cyan}
          emissiveIntensity={0.55}
          roughness={0.22}
          metalness={0.45}
          transparent
          opacity={0.82}
        />
      </mesh>

      {/* Subtle horizontal rule bars inside the engine */}
      {[-0.24, 0, 0.24].map((y, idx) => (
        <mesh key={idx} position={[0, y, 0.115]}>
          <boxGeometry args={[0.56, 0.045, 0.02]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.85} />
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
    const pulse = 1 + Math.sin(t * 2.0) * 0.04;
    sealRef.current.scale.set(pulse, pulse, pulse);
    sealRef.current.position.y = position[1] + Math.sin(t * 1.05 + 3.2) * 0.055;
  });

  return (
    <group ref={sealRef} position={position} rotation={[0.04, -0.2, 0]}>
      {/* Outer teal ring */}
      <mesh>
        <torusGeometry args={[0.38, 0.036, 16, 48]} />
        <meshStandardMaterial
          color={palette.teal}
          emissive={palette.teal}
          emissiveIntensity={0.65}
          roughness={0.2}
        />
      </mesh>
      {/* Inner teal medallion */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.34, 0.34, 0.07, 40]} />
        <meshPhysicalMaterial
          color={palette.teal}
          emissive={palette.teal}
          emissiveIntensity={0.35}
          roughness={0.22}
          clearcoat={0.75}
        />
      </mesh>
      {/* Crisp white 3D checkmark */}
      <group position={[0, 0, 0.05]} rotation={[0, 0, -0.18]}>
        <mesh position={[-0.08, -0.02, 0]} rotation={[0, 0, 0.68]}>
          <boxGeometry args={[0.14, 0.054, 0.04]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
        <mesh position={[0.06, 0.03, 0]} rotation={[0, 0, -0.78]}>
          <boxGeometry args={[0.26, 0.054, 0.04]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
      </group>
    </group>
  );
}

function WorkflowConnections({ palette, motion }: { palette: Palette; motion: boolean }) {
  const paths = useMemo(() => {
    const specs: { pts: [number, number, number][]; color: string; speed: number; offset: number }[] = [
      // Purchase Order -> Validation Engine
      {
        pts: [[-2.05, 0.65, -0.75], [-1.1, 0.45, -0.35], [-0.45, 0.2, 0.0]],
        color: palette.blue,
        speed: 0.44,
        offset: 0.0,
      },
      // Supplier Invoice -> Validation Engine
      {
        pts: [[-1.75, 0.02, 0.65], [-0.95, 0.04, 0.38], [-0.45, 0.04, 0.08]],
        color: palette.cyan,
        speed: 0.48,
        offset: 0.25,
      },
      // GRN & Delivery Proof -> Validation Engine
      {
        pts: [[-1.65, -0.82, 0.15], [-0.95, -0.52, 0.12], [-0.4, -0.2, 0.05]],
        color: palette.blue,
        speed: 0.4,
        offset: 0.5,
      },
      // Validation Engine -> Verified Invoice
      {
        pts: [[0.65, 0.04, 0.08], [1.28, 0.12, 0.22], [1.9, 0.16, 0.35]],
        color: palette.teal,
        speed: 0.46,
        offset: 0.72,
      },
    ];

    return specs.map((spec) => {
      const curve = new CatmullRomCurve3(spec.pts.map((p) => new Vector3(...p)));
      const tube = new TubeGeometry(curve, 40, 0.018, 10, false);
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
            <meshBasicMaterial color={p.color} transparent opacity={0.68} />
          </mesh>
          <mesh
            ref={(el) => {
              particleRefs.current[idx] = el;
            }}
          >
            <sphereGeometry args={[0.052, 12, 12]} />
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
    const targetRx = 0.08 - pointer.y * 0.07;
    const targetRy = -0.06 + pointer.x * 0.12;
    const step = Math.min(delta, 0.05);
    rootRef.current.rotation.x = MathUtils.damp(rootRef.current.rotation.x, targetRx, 5, step);
    rootRef.current.rotation.y = MathUtils.damp(rootRef.current.rotation.y, targetRy, 5, step);
    if (motion) invalidate();
  });

  return (
    <>
      <SceneEnvironment />
      <ambientLight intensity={palette.ambientIntensity} />
      <directionalLight position={[-4, 6, 7]} intensity={palette.keyIntensity} color="#ffffff" castShadow />
      <directionalLight position={[4, 3, 3]} intensity={0.8} color={palette.cyan} />

      <group ref={rootRef} position={[0, 0.08, 0]}>
        {/* Very subtle architectural floor grid (~50% reduced opacity) */}
        <gridHelper
          args={[14, 22, palette.gridMain, palette.gridSub]}
          position={[0, -1.6, -0.2]}
          rotation={[0, 0.2, 0]}
        >
          <lineBasicMaterial attach="material" color={palette.gridMain} transparent opacity={0.18} />
        </gridHelper>

        {/* LEFT STAGE: Purchase Order (behind) + Supplier Invoice (prominent front) + GRN/POD */}
        <DocumentSlab
          position={[-2.35, 0.55, -0.85]}
          rotation={[0.04, 0.22, -0.02]}
          size={[1.56, 2.02, 0.1]}
          accent={palette.blue}
          secondary={palette.cyan}
          rows={4}
          palette={palette}
          floatPhase={0.3}
          motion={motion}
        />

        <DocumentSlab
          position={[-1.92, -0.02, 0.58]}
          rotation={[0.05, 0.24, -0.01]}
          size={[1.68, 2.18, 0.11]}
          accent={palette.cyan}
          secondary={palette.teal}
          rows={4}
          scanBeam
          palette={palette}
          floatPhase={1.4}
          motion={motion}
        />

        <DocumentSlab
          position={[-2.42, -0.95, 0.22]}
          rotation={[0.07, 0.2, 0.02]}
          size={[1.04, 1.32, 0.08]}
          accent={palette.teal}
          secondary={palette.teal}
          rows={3}
          palette={palette}
          floatPhase={2.5}
          floatAmp={0.04}
          motion={motion}
        />

        <DocumentSlab
          position={[-1.25, -1.08, -0.78]}
          rotation={[0.06, 0.16, 0.01]}
          size={[0.98, 1.24, 0.08]}
          accent={palette.blue}
          secondary={palette.cyan}
          rows={3}
          palette={palette}
          floatPhase={3.3}
          floatAmp={0.04}
          motion={motion}
        />

        {/* CENTER STAGE: Floating Financial Validation Engine */}
        <FloatingValidationEngine palette={palette} motion={motion} />

        {/* CURVED ANIMATED CONNECTION PATHS */}
        <WorkflowConnections palette={palette} motion={motion} />

        {/* RIGHT STAGE: Final Verified Invoice + Teal Verification Seal */}
        <DocumentSlab
          position={[2.22, 0.12, 0.38]}
          rotation={[0.04, -0.22, 0.01]}
          size={[1.68, 2.18, 0.11]}
          accent={palette.teal}
          secondary={palette.teal}
          rows={4}
          verified
          palette={palette}
          floatPhase={3.2}
          motion={motion}
        />
        <TealVerificationSeal position={[2.84, 0.96, 0.62]} palette={palette} motion={motion} />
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
          dpr={[1, 1.75]}
          frameloop={reducedMotion ? "demand" : "always"}
          camera={{ position: [0, 0.35, 7.35], fov: 35, near: 0.1, far: 40 }}
          onCreated={({ gl, invalidate }) => {
            gl.setClearColor(new Color(palette.bg), 0);
            wake.current = invalidate;
          }}
          fallback={<PipelineStaticFallback />}
        >
          <PipelineScene palette={palette} motion={!reducedMotion} pointer={pointer} />
        </Canvas>
      </PipelineFallbackBoundary>

      {/* Crisp DOM-based typography overlays for workflow stages & validation indicators */}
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
