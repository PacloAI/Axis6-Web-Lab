import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { TransformControls as ThreeTransformControls } from 'three/addons/controls/TransformControls.js';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { PLATE_HALF_THICKNESS_M, type RoboticsPhysicsWorld } from '../physics/rapierWorld';
import type {
  ControlMode,
  GizmoMode,
  JointTuple,
  QuatTuple,
  RobotModelConfig,
  SceneObjectSpec,
  FloorMarker,
  Vec3Tuple,
} from '../robotics/types';
import { LabWorkbench, InteractivePhysicsObjects, StudioEnvironmentRig } from './LabEnvironment';
import { RobotArmMesh } from './RobotArmMesh';
import { isSoftwareGl } from './materials';

export type CameraPreset = 'perspective' | 'top' | 'front' | 'side';

const CAMERA_PRESETS: Record<
  CameraPreset,
  { pos: Vec3Tuple; target: Vec3Tuple }
> = {
  perspective: { pos: [1.05, 0.78, 1.05], target: [0.28, 0.22, -0.04] },
  top: { pos: [0.35, 1.45, 0.02], target: [0.35, 0.05, -0.04] },
  front: { pos: [1.35, 0.38, 0.0], target: [0.25, 0.25, 0.0] },
  side: { pos: [0.32, 0.42, 1.35], target: [0.32, 0.24, 0.0] },
};

interface SimulationLoopDriverProps {
  onStepFrame: (dt: number) => void;
  simulationRunning: boolean;
}

/**
 * Drives physics and playback stepping inside R3F.
 * On software WebGL (SwiftShader), uses a paced ~80ms timer with invalidate()
 * so headless Chromium never starves the main thread.
 */
const SimulationLoopDriver: React.FC<SimulationLoopDriverProps> = ({
  onStepFrame,
  simulationRunning,
}) => {
  const { invalidate, gl } = useThree();
  const stepRef = useRef(onStepFrame);
  stepRef.current = onStepFrame;

  useFrame((_, delta) => {
    if (!isSoftwareGl && simulationRunning) {
      stepRef.current(Math.min(delta, 0.05));
    }
  });

  useEffect(() => {
    if (!isSoftwareGl) return;
    let alive = true;
    let timerId = 0;

    const scheduleNext = () => {
      if (!alive) return;
      const context = gl.getContext() as WebGL2RenderingContext | null;
      if (context && typeof context.fenceSync === 'function') {
        const sync = context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE, 0);
        context.flush();
        const poll = () => {
          if (!alive) {
            if (sync) context.deleteSync(sync);
            return;
          }
          const status = sync
            ? context.getSyncParameter(sync, context.SYNC_STATUS)
            : context.SIGNALED;
          if (status === context.UNSIGNALED) {
            timerId = window.setTimeout(poll, 10);
          } else {
            if (sync) context.deleteSync(sync);
            timerId = window.setTimeout(() => {
              if (!alive) return;
              if (simulationRunning) {
                stepRef.current(0.032);
              }
              invalidate();
              scheduleNext();
            }, 85);
          }
        };
        timerId = window.setTimeout(poll, 10);
      } else {
        timerId = window.setTimeout(() => {
          if (!alive) return;
          if (simulationRunning) {
            stepRef.current(0.032);
          }
          invalidate();
          scheduleNext();
        }, 90);
      }
    };

    invalidate();
    scheduleNext();

    return () => {
      alive = false;
      window.clearTimeout(timerId);
    };
  }, [gl, invalidate, simulationRunning]);

  return null;
};

interface CameraRigProps {
  cameraPreset: CameraPreset;
  presetTrigger: number;
  orbitEnabled: boolean;
  zoomEnabled: boolean;
  orbitRef: React.RefObject<OrbitControlsImpl | null>;
}

const CameraRig: React.FC<CameraRigProps> = ({
  cameraPreset,
  presetTrigger,
  orbitEnabled,
  zoomEnabled,
  orbitRef,
}) => {
  const { camera, invalidate } = useThree();
  const desiredPos = useRef(new THREE.Vector3(...CAMERA_PRESETS.perspective.pos));
  const desiredTarget = useRef(new THREE.Vector3(...CAMERA_PRESETS.perspective.target));
  const animating = useRef(false);

  useEffect(() => {
    const preset = CAMERA_PRESETS[cameraPreset];
    desiredPos.current.set(...preset.pos);
    desiredTarget.current.set(...preset.target);
    animating.current = true;
    invalidate();
  }, [cameraPreset, presetTrigger, invalidate]);

  useFrame((_, delta) => {
    if (!animating.current || !orbitRef.current) return;
    const dt = Math.min(delta, 0.05);
    const alpha = 1 - Math.exp(-8 * dt);
    camera.position.lerp(desiredPos.current, alpha);
    orbitRef.current.target.lerp(desiredTarget.current, alpha);
    orbitRef.current.update();

    if (
      camera.position.distanceTo(desiredPos.current) < 0.008 &&
      orbitRef.current.target.distanceTo(desiredTarget.current) < 0.008
    ) {
      camera.position.copy(desiredPos.current);
      orbitRef.current.target.copy(desiredTarget.current);
      orbitRef.current.update();
      animating.current = false;
    } else if (isSoftwareGl) {
      invalidate();
    }
  });

  return (
    <OrbitControls
      ref={orbitRef}
      makeDefault
      enabled={orbitEnabled}
      enableZoom={zoomEnabled}
      enableDamping={!isSoftwareGl}
      dampingFactor={0.08}
      minDistance={0.35}
      maxDistance={4.0}
      maxPolarAngle={Math.PI * 0.49}
      target={CAMERA_PRESETS.perspective.target}
      onStart={() => {
        animating.current = false;
      }}
      onChange={() => {
        if (isSoftwareGl) invalidate();
      }}
    />
  );
};

interface IkGizmoControllerProps {
  enabled: boolean;
  gizmoMode: GizmoMode;
  targetPosition: Vec3Tuple;
  targetQuaternion: QuatTuple;
  onTargetDrag: (pos: Vec3Tuple, quat: QuatTuple) => void;
  onDraggingChange: (dragging: boolean) => void;
  /** Filled with a check "is a gizmo handle under the pointer / being dragged?" for other tools. */
  gizmoHotRef: React.MutableRefObject<() => boolean>;
}

const IkGizmoController: React.FC<IkGizmoControllerProps> = ({
  enabled,
  gizmoMode,
  targetPosition,
  targetQuaternion,
  onTargetDrag,
  onDraggingChange,
  gizmoHotRef,
}) => {
  const [targetObj, setTargetObj] = useState<THREE.Group | null>(null);
  const targetMarkerRef = useRef<THREE.Group | null>(null);
  const isDragging = useRef(false);
  const { camera, gl, scene, invalidate } = useThree();

  const onTargetDragRef = useRef(onTargetDrag);
  onTargetDragRef.current = onTargetDrag;
  const onDraggingChangeRef = useRef(onDraggingChange);
  onDraggingChangeRef.current = onDraggingChange;

  const attachRef = useCallback((node: THREE.Group | null) => {
    targetMarkerRef.current = node;
    setTargetObj(node);
  }, []);

  // Mount native Three.js TransformControls and add its helper to the scene
  const controlsRef = useRef<ThreeTransformControls | null>(null);

  useEffect(() => {
    if (!enabled || !targetObj) return;
    const controls = new ThreeTransformControls(camera, gl.domElement);
    controls.setSize(0.85);
    controls.setMode(gizmoMode);
    controls.attach(targetObj);
    const helper = controls.getHelper();
    scene.add(helper);
    controlsRef.current = controls;

    const handleDraggingChanged = (event: { value: unknown }) => {
      const dragging = Boolean(event.value);
      isDragging.current = dragging;
      onDraggingChangeRef.current(dragging);
    };

    const handleObjectChange = () => {
      if (!targetMarkerRef.current) return;
      const p = targetMarkerRef.current.position;
      const q = targetMarkerRef.current.quaternion;
      onTargetDragRef.current([p.x, p.y, p.z], [q.x, q.y, q.z, q.w]);
      if (isSoftwareGl) invalidate();
    };

    controls.addEventListener('dragging-changed', handleDraggingChanged);
    controls.addEventListener('objectChange', handleObjectChange);
    // TransformControls tracks the hovered handle in `axis` (set on pointer hover, before the click)
    gizmoHotRef.current = () => isDragging.current || controls.axis !== null;
    if (isSoftwareGl) invalidate();

    return () => {
      gizmoHotRef.current = () => false;
      controls.removeEventListener('dragging-changed', handleDraggingChanged);
      controls.removeEventListener('objectChange', handleObjectChange);
      controls.detach();
      scene.remove(helper);
      controls.dispose();
      controlsRef.current = null;
    };
  }, [enabled, targetObj, camera, gl, scene, invalidate]);

  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.setMode(gizmoMode);
      if (isSoftwareGl) invalidate();
    }
  }, [gizmoMode, invalidate]);

  // Keep gizmo anchor synced with IK target when not actively dragging
  useEffect(() => {
    if (!targetMarkerRef.current || isDragging.current) return;
    targetMarkerRef.current.position.set(...targetPosition);
    targetMarkerRef.current.quaternion.set(...targetQuaternion);
    if (isSoftwareGl) invalidate();
  }, [targetPosition, targetQuaternion, invalidate]);

  if (!enabled) return null;

  return (
    <group
      ref={attachRef}
      position={targetPosition}
      quaternion={targetQuaternion}
    >
      <mesh>
        <sphereGeometry args={[0.014, 14, 14]} />
        <meshBasicMaterial color="#4a90ff" transparent opacity={0.85} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.024, 0.03, 24]} />
        <meshBasicMaterial color="#4a90ff" side={THREE.DoubleSide} transparent opacity={0.75} />
      </mesh>
    </group>
  );
};

export interface RoboticsViewportProps {
  physicsWorld: RoboticsPhysicsWorld | null;
  jointAnglesDeg: JointTuple;
  gripperWidthMm: number;
  isGrasping: boolean;
  controlMode: ControlMode;
  gizmoMode: GizmoMode;
  ikTargetPosition: Vec3Tuple;
  ikTargetQuaternion: QuatTuple;
  selectedNodeId: string | null;
  showJointAxes: boolean;
  showWorkspace: boolean;
  showGrid: boolean;
  simulationRunning: boolean;
  cameraPreset: CameraPreset;
  presetTrigger: number;
  onStepFrame: (dt: number) => void;
  onIkTargetDrag: (pos: Vec3Tuple, quat: QuatTuple) => void;
  onSelectEndEffector: () => void;
  onSelectNode: (nodeId: string) => void;
  sceneObjects: SceneObjectSpec[];
  markers: FloorMarker[];
  onMoveMarker: (id: string, x: number, z: number) => void;
  /** Training goal to draw (e.g. reach target during a policy preview). */
  goalMarker: Vec3Tuple | null;
  robot: RobotModelConfig;
  /** Balance plate radius when the plate tool is mounted, else null (gripper). */
  plateRadiusM: number | null;
}

/**
 * Balance plate: follows the physics plate body (aluminium disc with a rubber top), plus a mounting
 * arm under it reaching back to the wrist flange. In plate-local coordinates the tool axis toward
 * the wrist is -X (the plate's +Y is the TCP's -X, see PLATE_ALIGN), so the arm runs from the
 * plate center to x = -mountLengthM. Visual only; the physics plate is the disc.
 */
const PlateToolMesh: React.FC<{ physicsWorld: RoboticsPhysicsWorld | null; radiusM: number; mountLengthM: number }> = ({
  physicsWorld,
  radiusM,
  mountLengthM,
}) => {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    const pose = physicsWorld?.getPlatePose();
    if (!pose || !ref.current) return;
    ref.current.position.set(...pose.position);
    ref.current.quaternion.set(...pose.quaternion);
  });
  return (
    <group ref={ref}>
      <mesh castShadow receiveShadow>
        <cylinderGeometry args={[radiusM, radiusM, 2 * PLATE_HALF_THICKNESS_M, 48]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.35} metalness={0.7} />
      </mesh>
      <mesh position={[0, PLATE_HALF_THICKNESS_M + 0.0005, 0]} receiveShadow>
        <cylinderGeometry args={[radiusM * 0.97, radiusM * 0.97, 0.001, 48]} />
        <meshStandardMaterial color="#1e293b" roughness={0.9} />
      </mesh>
      {/* Mounting arm from the wrist flange to the plate center, under the plate */}
      <mesh position={[-mountLengthM / 2, -PLATE_HALF_THICKNESS_M - 0.006, 0]} castShadow>
        <boxGeometry args={[mountLengthM, 0.012, 0.024]} />
        <meshStandardMaterial color="#94a3b8" roughness={0.4} metalness={0.6} />
      </mesh>
      <mesh position={[0, -PLATE_HALF_THICKNESS_M - 0.006, 0]} castShadow>
        <cylinderGeometry args={[0.022, 0.022, 0.012, 24]} />
        <meshStandardMaterial color="#94a3b8" roughness={0.4} metalness={0.6} />
      </mesh>
      {/* Center target ring */}
      <mesh position={[0, PLATE_HALF_THICKNESS_M + 0.0012, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[radiusM * 0.18, radiusM * 0.21, 40]} />
        <meshBasicMaterial color="#34d399" />
      </mesh>
    </group>
  );
};

export const RoboticsViewport: React.FC<RoboticsViewportProps> = ({
  sceneObjects,
  markers,
  onMoveMarker,
  goalMarker,
  robot,
  plateRadiusM,
  physicsWorld,
  jointAnglesDeg,
  gripperWidthMm,
  isGrasping,
  controlMode,
  gizmoMode,
  ikTargetPosition,
  ikTargetQuaternion,
  selectedNodeId,
  showJointAxes,
  showWorkspace,
  showGrid,
  simulationRunning,
  cameraPreset,
  presetTrigger,
  onStepFrame,
  onIkTargetDrag,
  onSelectEndEffector,
  onSelectNode,
}) => {
  const orbitRef = useRef<OrbitControlsImpl | null>(null);
  const [gizmoDragging, setGizmoDragging] = useState(false);
  const [objectDragging, setObjectDragging] = useState(false);
  // Set by the IK gizmo: true while a gizmo handle is hovered or dragged (props must not grab then)
  const gizmoHotRef = useRef<() => boolean>(() => false);
  const [viewportWheelActive, setViewportWheelActive] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  const handleCreated = useCallback(
    ({ gl }: { gl: THREE.WebGLRenderer }) => {
      gl.outputColorSpace = THREE.SRGBColorSpace;
      gl.toneMapping = THREE.ACESFilmicToneMapping;
      gl.toneMappingExposure = 1.1;

      const canvas = gl.domElement;
      canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        setContextLost(true);
      });
      canvas.addEventListener('webglcontextrestored', () => {
        setContextLost(false);
      });
    },
    [],
  );

  if (contextLost) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#121212] text-sm text-slate-300">
        WebGL context interrupted. Reloading graphics context...
      </div>
    );
  }

  return (
    <div
      className="relative h-full w-full select-none bg-[#121212]"
      data-testid="robotics-viewport"
      onPointerDown={() => setViewportWheelActive(true)}
      onPointerLeave={() => setViewportWheelActive(false)}
    >
      <Canvas
        dpr={isSoftwareGl ? 1 : [1, 2]}
        shadows={!isSoftwareGl}
        frameloop={isSoftwareGl ? 'demand' : 'always'}
        camera={{
          fov: 44,
          near: 0.04,
          far: 30,
          position: CAMERA_PRESETS.perspective.pos,
        }}
        gl={{
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: true,
        }}
        onCreated={handleCreated}
      >
        <StudioEnvironmentRig />
        <SimulationLoopDriver
          onStepFrame={onStepFrame}
          simulationRunning={simulationRunning}
        />
        <CameraRig
          cameraPreset={cameraPreset}
          presetTrigger={presetTrigger}
          orbitEnabled={!gizmoDragging && !objectDragging}
          zoomEnabled={viewportWheelActive}
          orbitRef={orbitRef}
        />

        <LabWorkbench showGrid={showGrid} />

        {plateRadiusM !== null && (
          <PlateToolMesh physicsWorld={physicsWorld} radiusM={plateRadiusM} mountLengthM={robot.tcpOffsetFromJ6[1]} />
        )}

        <RobotArmMesh
          config={robot}
          showGripper={plateRadiusM === null}
          jointAnglesDeg={jointAnglesDeg}
          gripperWidthMm={gripperWidthMm}
          isGrasping={isGrasping}
          selectedNodeId={selectedNodeId}
          showJointAxes={showJointAxes}
          showWorkspace={showWorkspace}
          onSelectEndEffector={onSelectEndEffector}
          onSelectJoint={onSelectNode}
        />

        <InteractivePhysicsObjects
          physicsWorld={physicsWorld}
          specs={sceneObjects}
          selectedObjectId={selectedNodeId}
          onSelectObject={onSelectNode}
          onDragChange={setObjectDragging}
          isGizmoHot={() => gizmoHotRef.current()}
          markers={markers}
          onMoveMarker={onMoveMarker}
        />

        {goalMarker && (
          <group position={goalMarker}>
            {/* Training goal + 5 cm success zone */}
            <mesh>
              <sphereGeometry args={[0.012, 16, 12]} />
              <meshBasicMaterial color="#34d399" />
            </mesh>
            <mesh>
              <sphereGeometry args={[0.05, 20, 14]} />
              <meshBasicMaterial color="#34d399" wireframe transparent opacity={0.25} depthWrite={false} />
            </mesh>
          </group>
        )}

        <IkGizmoController
          enabled={controlMode === 'ik'}
          gizmoMode={gizmoMode}
          targetPosition={ikTargetPosition}
          targetQuaternion={ikTargetQuaternion}
          onTargetDrag={onIkTargetDrag}
          onDraggingChange={setGizmoDragging}
          gizmoHotRef={gizmoHotRef}
        />
      </Canvas>
    </div>
  );
};
