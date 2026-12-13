"use client";

import { Component, useEffect, useMemo, useRef, type ReactNode } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useReducedMotion } from "framer-motion";
import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, MathUtils,
  PMREMGenerator, Vector2,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { useTheme } from "@/lib/theme";

const TWO_PI = Math.PI * 2;
const palettes = {
  dark: {
    alloy: "#799acf", shadow: "#193b77", porcelain: "#b6d1f3",
    accent: "#42d4ff", secondary: "#8491ff", trace: "#518eee",
    deep: "#081331", mid: "#1557a8", pearl: "#aaddf9", node: "#b8f3ff",
  },
  light: {
    alloy: "#8fa5cc", shadow: "#294776", porcelain: "#e5efff",
    accent: "#006dce", secondary: "#465ecd", trace: "#3865ac",
    deep: "#27549d", mid: "#548bdb", pearl: "#e4f4ff", node: "#1367c1",
  },
};
type Palette = (typeof palettes)[keyof typeof palettes];

const globeVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vUv = uv;
    vNormal = normalize(normalMatrix * normal);
    vec4 positionOnCamera = modelViewMatrix * vec4(position, 1.0);
    vView = -positionOnCamera.xyz;
    gl_Position = projectionMatrix * positionOnCamera;
  }
`;

const globeFragment = /* glsl */ `
  uniform vec3 deep;
  uniform vec3 mid;
  uniform vec3 pearl;
  uniform vec3 signal;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vView;

  float gridLine(float position, float width) {
    float distanceToLine = abs(fract(position + 0.5) - 0.5);
    return 1.0 - smoothstep(width, width + min(fwidth(position), 0.16), distanceToLine);
  }

  void main() {
    vec3 normal = normalize(vNormal);
    vec3 viewDirection = normalize(vView);
    vec3 light = normalize(vec3(-0.55, 0.65, 0.8));
    float diffuse = max(0.0, dot(normal, light));
    float facing = max(0.0, dot(normal, viewDirection));
    float reflection = pow(max(0.0, dot(normal, normalize(light + viewDirection))), 20.0);
    float rim = pow(1.0 - facing, 2.6);
    vec2 grid = vUv * vec2(28.0, 14.0);
    float poleFade = smoothstep(0.0, 0.12, sin(vUv.y * 3.14159));
    float lattice = max(gridLine(grid.x, 0.014) * poleFade, gridLine(grid.y, 0.018));
    float dotPattern = gridLine(grid.x, 0.045) * gridLine(grid.y, 0.045) * poleFade;
    float islands = step(0.23, sin(floor(grid.x + 0.5) * 2.11 + floor(grid.y + 0.5) * 1.61));
    float arc = gridLine(vUv.y * 13.0 + sin(vUv.x * 12.566) * 0.72, 0.013);
    float sweep = smoothstep(0.66, 0.95, sin(vUv.x * 18.85 - vUv.y * 9.0));
    vec3 color = mix(deep, mid, 0.18 + diffuse * 0.68);
    color += pearl * (reflection * 0.64 + rim * 0.26);
    color = mix(color, signal, lattice * (0.19 + diffuse * 0.2));
    color += signal * (dotPattern * (0.16 + islands * 0.5) + arc * sweep * 0.28);
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const particleVertex = /* glsl */ `
  attribute float radius;
  attribute float brightness;
  uniform float pixelRatio;
  varying float strength;
  void main() {
    strength = brightness;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = radius * pixelRatio;
  }
`;

const particleFragment = /* glsl */ `
  uniform vec3 tint;
  varying float strength;
  void main() {
    float radius = length(gl_PointCoord - 0.5) * 2.0;
    float core = exp(-34.0 * radius * radius);
    float halo = exp(-7.0 * radius * radius) * 0.26;
    gl_FragColor = vec4(tint, (core + halo) * strength * (1.0 - smoothstep(0.7, 1.0, radius)));
    #include <colorspace_fragment>
  }
`;

function Environment() {
  const { gl, scene, invalidate } = useThree();
  useEffect(() => {
    const room = new RoomEnvironment();
    const generator = new PMREMGenerator(gl);
    const lighting = generator.fromScene(room, .055);
    const previous = scene.environment;
    scene.environment = lighting.texture;
    room.dispose();
    generator.dispose();
    invalidate();
    return () => {
      scene.environment = previous;
      lighting.dispose();
    };
  }, [gl, scene, invalidate]);
  return null;
}

function Globe({ palette }: { palette: Palette }) {
  const uniforms = useMemo(() => ({
    deep: { value: new Color(palette.deep) },
    mid: { value: new Color(palette.mid) },
    pearl: { value: new Color(palette.pearl) },
    signal: { value: new Color(palette.accent) },
  }), [palette]);
  return <mesh rotation={[.14, -.35, -.24]}>
    <sphereGeometry args={[1.54, 72, 48]} />
    <shaderMaterial uniforms={uniforms} vertexShader={globeVertex} fragmentShader={globeFragment} />
  </mesh>;
}

function Dial({ radius, palette, large = false }: { radius: number; palette: Palette; large?: boolean }) {
  const ticks = useMemo(() => {
    const positions: number[] = [];
    const count = large ? 144 : 84;
    for (let i = 0; i < count; i++) {
      const angle = i / count * TWO_PI;
      const inner = radius + .09;
      const outer = inner + (i % 12 === 0 ? .15 : i % 3 === 0 ? .09 : .042);
      positions.push(Math.cos(angle) * inner, Math.sin(angle) * inner, .02, Math.cos(angle) * outer, Math.sin(angle) * outer, .02);
    }
    return new Float32BufferAttribute(positions, 3);
  }, [radius, large]);
  const arcs = large ? 5 : 4;
  return <group>
    <mesh>
      <torusGeometry args={[radius, large ? .052 : .034, 10, 140]} />
      <meshStandardMaterial color={palette.alloy} metalness={.86} roughness={.25} />
    </mesh>
    <mesh>
      <torusGeometry args={[radius - .112, .012, 7, 128]} />
      <meshStandardMaterial color={palette.shadow} metalness={.65} roughness={.35} />
    </mesh>
    <lineSegments>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[ticks.array, 3]} /></bufferGeometry>
      <lineBasicMaterial color={palette.trace} transparent opacity={.73} />
    </lineSegments>
    {[...Array(arcs)].map((_, i) => {
      const sweep = TWO_PI / arcs;
      const start = sweep * i + .12;
      return <group key={i} rotation={[0, 0, start]}>
        <mesh position-z={.025}>
          <ringGeometry args={[radius - .085, radius + .069, 48, 1, 0, sweep * .69]} />
          <meshStandardMaterial color={i % 2 ? palette.porcelain : palette.shadow} roughness={.29} metalness={.82} side={DoubleSide} />
        </mesh>
        <mesh position-z={.052} rotation-z={.045}>
          <torusGeometry args={[radius + .035, .015, 7, 48, sweep * (i === 1 ? .48 : .24)]} />
          <meshBasicMaterial color={i === 2 ? palette.secondary : palette.accent} />
        </mesh>
        {large && <group position={[radius, 0, .055]}>
          <mesh>
            <boxGeometry args={[.22, .11, .125]} />
            <meshStandardMaterial color={palette.porcelain} metalness={.73} roughness={.32} />
          </mesh>
          <mesh position-z={.069}>
            <boxGeometry args={[.11, .018, .009]} />
            <meshBasicMaterial color={palette.accent} />
          </mesh>
        </group>}
      </group>;
    })}
  </group>;
}

function SignalField({ color }: { color: string }) {
  const geometry = useMemo(() => {
    const positions = [], sizes = [], strengths = [];
    for (let i = 0; i < 164; i++) {
      const angle = i * 2.399963;
      const distance = 2.7 + (i * .6180339 % 1) * 1.9;
      const elevation = Math.sin(i * 1.71) * .73;
      positions.push(Math.cos(angle) * distance * Math.cos(elevation), Math.sin(angle) * distance * Math.cos(elevation), Math.sin(elevation) * distance);
      sizes.push(i % 13 === 0 ? 8 : 2 + (i % 7) * .5);
      strengths.push(i % 13 === 0 ? .92 : .28 + (i % 7) * .064);
    }
    const points = new BufferGeometry();
    points.setAttribute("position", new Float32BufferAttribute(positions, 3));
    points.setAttribute("radius", new Float32BufferAttribute(sizes, 1));
    points.setAttribute("brightness", new Float32BufferAttribute(strengths, 1));
    return points;
  }, []);
  const dpr = useThree((state) => state.viewport.dpr);
  const uniforms = useMemo(() => ({ tint: { value: new Color(color) }, pixelRatio: { value: dpr } }), [color, dpr]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <points geometry={geometry}>
    <shaderMaterial uniforms={uniforms} vertexShader={particleVertex} fragmentShader={particleFragment} transparent depthWrite={false} />
  </points>;
}

const satellites = [
  { angle: .28, radius: 2.73, rotation: [.84, -.46, -.36] as const, size: .15 },
  { angle: 3.43, radius: 2.73, rotation: [.84, -.46, -.36] as const, size: .13 },
  { angle: 4.85, radius: 2.38, rotation: [-.48, .85, .16] as const, size: .12 },
  { angle: 2.04, radius: 2.38, rotation: [-.48, .85, .16] as const, size: .16 },
];

function Sculpture({ palette, motion, pointer }: { palette: Palette; motion: boolean; pointer: Vector2 }) {
  const object = useRef<Group>(null);
  const globe = useRef<Group>(null);
  const elapsed = useRef(0);
  const { size, invalidate } = useThree();
  const scale = Math.min(1, size.width / Math.max(size.height * .93, 1));

  useEffect(() => {
    if (motion) invalidate();
  }, [motion, invalidate]);

  useFrame((_, delta) => {
    if (!object.current || !globe.current || !motion) return;
    const step = Math.min(delta, .055);
    elapsed.current = Math.min(3.25, elapsed.current + step);
    const intro = .36 * (1 - elapsed.current / 3.25) ** 3;
    const x = -.08 - pointer.y * .16;
    const y = intro + pointer.x * .24;
    object.current.rotation.x = MathUtils.damp(object.current.rotation.x, x, 6, step);
    object.current.rotation.y = MathUtils.damp(object.current.rotation.y, y, 6, step);
    globe.current.rotation.y = MathUtils.damp(globe.current.rotation.y, -intro * .6 + pointer.x * .12, 5, step);
    if (elapsed.current < 3.25 || Math.abs(object.current.rotation.x - x) + Math.abs(object.current.rotation.y - y) > .001) invalidate();
  });

  return <>
    <Environment />
    <ambientLight intensity={.66} />
    <directionalLight position={[-3, 4, 5]} color="#e1f3ff" intensity={2.8} />
    <pointLight position={[2.8, -.4, -3]} color={palette.accent} intensity={35} distance={9} />
    <group ref={object} scale={scale} rotation={[-.08, motion ? .32 : 0, -.09]}>
      <group ref={globe}><Globe palette={palette} /></group>
      <group rotation={[.84, -.46, -.36]}><Dial radius={2.73} palette={palette} large /></group>
      <group rotation={[-.48, .85, .16]}><Dial radius={2.38} palette={palette} /></group>
      <group rotation={[1.24, .12, -.52]}><Dial radius={1.91} palette={palette} /></group>
      <group rotation={[.4, -.5, -.1]}>
        <mesh>
          <torusGeometry args={[3.29, .009, 5, 160]} />
          <meshBasicMaterial color={palette.trace} transparent opacity={.55} />
        </mesh>
        <mesh rotation-z={.41}>
          <torusGeometry args={[3.42, .014, 5, 100, Math.PI * 1.43]} />
          <meshBasicMaterial color={palette.secondary} transparent opacity={.38} />
        </mesh>
      </group>
      {satellites.map(({ angle, radius, rotation, size }, i) => <group key={angle} rotation={[...rotation]}>
        <group position={[Math.cos(angle) * radius, Math.sin(angle) * radius, .1]} rotation-z={angle}>
          <mesh>
            <octahedronGeometry args={[size, 0]} />
            <meshPhysicalMaterial color={palette.porcelain} metalness={.49} roughness={.18} clearcoat={1} emissive={palette.mid} emissiveIntensity={.34} />
          </mesh>
          <mesh position-z={size * .77}>
            <sphereGeometry args={[size * .31, 12, 10]} />
            <meshBasicMaterial color={i === 2 ? palette.secondary : palette.node} />
          </mesh>
        </group>
      </group>)}
      <SignalField color={palette.node} />
    </group>
  </>;
}

class NetworkFallback extends Component<{ children: ReactNode }, { unavailable: boolean }> {
  state = { unavailable: false };
  static getDerivedStateFromError() { return { unavailable: true }; }
  render() { return this.state.unavailable ? <div className="login-sculpture-fallback" /> : this.props.children; }
}

export function ThreeNetworkBg() {
  const reduced = useReducedMotion();
  const { theme } = useTheme();
  const pointer = useMemo(() => new Vector2(), []);
  const wake = useRef<() => void>(() => undefined);

  return <div className="login-network" aria-hidden="true" data-scene-theme={theme}
    onPointerMove={(event) => {
      if (reduced || event.pointerType === "touch") return;
      const rect = event.currentTarget.getBoundingClientRect();
      pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, (event.clientY - rect.top) / rect.height * 2 - 1);
      wake.current();
    }}
    onPointerLeave={() => { pointer.set(0, 0); wake.current(); }}>
    <NetworkFallback>
      <Canvas orthographic dpr={[1, 1.65]} frameloop="demand"
        camera={{ position: [0, 0, 12], zoom: 75, near: .1, far: 35 }}
        onCreated={({ invalidate }) => { wake.current = invalidate; }}
        fallback={<div className="login-sculpture-fallback" />}>
        <SceneCamera><Sculpture palette={palettes[theme]} motion={!reduced} pointer={pointer} /></SceneCamera>
      </Canvas>
    </NetworkFallback>
  </div>;
}

function SceneCamera({ children }: { children: ReactNode }) {
  const { camera, size, invalidate } = useThree();
  useEffect(() => {
    camera.zoom = size.height / (size.height < 225 ? 6.75 : 7.7);
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, size.height, invalidate]);
  return children;
}
