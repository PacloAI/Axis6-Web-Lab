import React from 'react';
import {
  Box,
  Camera,
  ChevronDown,
  ChevronRight,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  Layers,
  Plus,
  Trash2,
} from 'lucide-react';
import type { RobotModelConfig, SceneObjectRuntimeState, SceneObjectSpec } from '../robotics/types';
import type { CameraPreset } from '../scene/RoboticsViewport';

interface LeftSidebarProps {
  selectedNodeId: string | null;
  objectStates: SceneObjectRuntimeState[];
  showJointAxes: boolean;
  showWorkspace: boolean;
  showGrid: boolean;
  cameraPreset: CameraPreset;
  onSelectNode: (id: string) => void;
  onSelectEndEffector: () => void;
  onApproachObject: (objectId: string) => void;
  onToggleJointAxes: () => void;
  onToggleWorkspace: () => void;
  onToggleGrid: () => void;
  onSelectCameraPreset: (preset: CameraPreset) => void;
  sceneObjects: SceneObjectSpec[];
  onOpenInventory: () => void;
  onRemoveObject: (id: string) => void;
  onDuplicateObject: (id: string) => void;
  /** Paint a new label on the bench: a target ring or a square zone. */
  onAddMarker: (shape: 'circle' | 'square') => void;
  robot: RobotModelConfig;
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  sceneObjects,
  onOpenInventory,
  onRemoveObject,
  onDuplicateObject,
  onAddMarker,
  robot,
  selectedNodeId,
  objectStates,
  showJointAxes,
  showWorkspace,
  showGrid,
  cameraPreset,
  onSelectNode,
  onSelectEndEffector,
  onApproachObject,
  onToggleJointAxes,
  onToggleWorkspace,
  onToggleGrid,
  onSelectCameraPreset,
}) => {
  const [robotExpanded, setRobotExpanded] = React.useState(true);
  const [objectsExpanded, setObjectsExpanded] = React.useState(true);

  const selectedObjectSpec = sceneObjects.find(
    (o) => o.id === selectedNodeId,
  );
  const selectedObjectRuntime = objectStates.find(
    (o) => o.id === selectedNodeId,
  );

  return (
    <aside
      aria-label="Scene Hierarchy and Environment"
      className="flex h-full w-64 shrink-0 flex-col border-r border-white/10 bg-[#12161d] overflow-y-auto ide-scroll"
    >
      {/* Scene Hierarchy */}
      <div className="border-b border-white/10 p-2.5">
        <div className="mb-1.5 flex items-center justify-between">
          <h2 className="text-xs font-semibold tracking-wide text-slate-300">
            Scene Hierarchy
          </h2>
          <Layers className="h-3.5 w-3.5 text-slate-500" />
        </div>

        {/* Robot Arm Tree */}
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => setRobotExpanded((v) => !v)}
            className="flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-left text-xs font-medium text-slate-200 hover:bg-white/5 cursor-pointer"
          >
            {robotExpanded ? (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
            )}
            <span>{robot.name}</span>
          </button>

          {robotExpanded && (
            <div className="ml-3.5 space-y-0 border-l border-white/10 pl-2">
              <button
                type="button"
                onClick={() => onSelectNode('BASE')}
                className={`flex w-full items-center justify-between rounded px-2 py-0.5 text-xs cursor-pointer ${
                  selectedNodeId === 'BASE'
                    ? 'bg-amber-500/15 text-amber-300'
                    : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
              >
                <span>Base Pedestal</span>
                <span className="font-mono-tabular text-[11px] text-slate-500">
                  Fixed
                </span>
              </button>

              {robot.joints.map((joint) => (
                <button
                  key={joint.id}
                  type="button"
                  onClick={() => onSelectNode(joint.id)}
                  className={`flex w-full items-center justify-between rounded px-2 py-0.5 text-xs cursor-pointer ${
                    selectedNodeId === joint.id
                      ? 'bg-amber-500/15 text-amber-300'
                      : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <span>
                    {joint.id} · {joint.name}
                  </span>
                  <span className="text-[11px] text-slate-500">{joint.role}</span>
                </button>
              ))}

              <button
                type="button"
                onClick={onSelectEndEffector}
                className={`flex w-full items-center justify-between rounded px-2 py-0.5 text-xs font-medium cursor-pointer ${
                  selectedNodeId === 'TCP' || selectedNodeId === 'gripper'
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'text-sky-300 hover:bg-white/5'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Crosshair className="h-3 w-3" />
                  <span>End Effector (TCP)</span>
                </span>
                <span className="text-[11px] text-slate-400">IK</span>
              </button>
            </div>
          )}
        </div>

        {/* Scene Objects Tree */}
        <div className="mt-2 space-y-0.5">
          <button
            type="button"
            onClick={() => setObjectsExpanded((v) => !v)}
            className="flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-left text-xs font-medium text-slate-200 hover:bg-white/5 cursor-pointer"
          >
            {objectsExpanded ? (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
            )}
            <span className="flex-1">Workbench Objects</span>
            <span className="text-[11px] text-slate-500">{sceneObjects.length}</span>
          </button>
          <button
            type="button"
            onClick={onOpenInventory}
            aria-label="Open Lab Item Inventory"
            className="ml-3.5 flex w-[calc(100%-0.875rem)] items-center gap-1.5 rounded border border-dashed border-sky-500/40 px-2 py-0.5 text-left text-xs text-sky-300 hover:bg-sky-500/10 cursor-pointer"
          >
            <Plus className="h-3 w-3" /> Add item from inventory
          </button>
          <div className="ml-3.5 mt-1 flex w-[calc(100%-0.875rem)] gap-1">
            {(['circle', 'square'] as const).map((shape) => (
              <button
                key={shape}
                type="button"
                onClick={() => onAddMarker(shape)}
                title="Drag it on the bench to place it; Delete removes the selected label"
                className="flex flex-1 items-center gap-1.5 rounded border border-dashed border-white/15 px-2 py-0.5 text-left text-xs text-slate-300 hover:bg-white/5 cursor-pointer"
              >
                {shape === 'circle' ? (
                  <span className="inline-block h-2.5 w-2.5 rounded-full border border-current" />
                ) : (
                  <span className="inline-block h-2.5 w-2.5 border border-current" />
                )}
                {shape === 'circle' ? 'Circle label' : 'Square label'}
              </button>
            ))}
          </div>

          {objectsExpanded && (
            <div className="ml-3.5 space-y-0 border-l border-white/10 pl-2">
              {sceneObjects.map((obj) => {
                const runtime = objectStates.find((s) => s.id === obj.id);
                const isSelected = selectedNodeId === obj.id;
                return (
                  <div
                    key={obj.id}
                    className={`group flex w-full items-center rounded text-xs ${
                      isSelected ? 'bg-amber-500/15 text-amber-300' : 'text-slate-300 hover:bg-white/5'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectNode(obj.id)}
                      className="flex min-w-0 flex-1 items-center justify-between px-2 py-0.5 text-left cursor-pointer"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-xs"
                          style={{ backgroundColor: obj.color }}
                        />
                        <span className="truncate">{obj.name}</span>
                      </span>
                      {runtime?.isGrasped && (
                        <span className="text-[11px] text-emerald-400 shrink-0 ml-1">
                          Held
                        </span>
                      )}
                    </button>
                    {obj.kind !== 'container' && (
                      <button
                        type="button"
                        onClick={() => onRemoveObject(obj.id)}
                        aria-label={`Remove ${obj.name}`}
                        className="shrink-0 rounded p-0.5 text-slate-500 opacity-0 hover:text-red-400 group-hover:opacity-100 focus:opacity-100 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Selected Object Inspector */}
      {selectedObjectSpec && (
        <div className="border-b border-white/10 p-2.5 space-y-1.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-200">
              {selectedObjectSpec.name}
            </h3>
            <Box className="h-3.5 w-3.5 text-slate-500" />
          </div>
          {selectedObjectRuntime ? (
            <div className="grid grid-cols-3 gap-1 font-mono-tabular text-[11px] text-slate-300">
              <div className="rounded bg-[#1a202b] px-1.5 py-0.5">
                <span className="text-slate-500">X </span>
                {selectedObjectRuntime.position[0].toFixed(3)}
              </div>
              <div className="rounded bg-[#1a202b] px-1.5 py-0.5">
                <span className="text-slate-500">Y </span>
                {selectedObjectRuntime.position[1].toFixed(3)}
              </div>
              <div className="rounded bg-[#1a202b] px-1.5 py-0.5">
                <span className="text-slate-500">Z </span>
                {selectedObjectRuntime.position[2].toFixed(3)}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1 font-mono-tabular text-[11px] text-slate-300">
              <div className="rounded bg-[#1a202b] px-1.5 py-0.5">
                <span className="text-slate-500">X </span>
                {selectedObjectSpec.initialPosition[0].toFixed(3)}
              </div>
              <div className="rounded bg-[#1a202b] px-1.5 py-0.5">
                <span className="text-slate-500">Y </span>
                {selectedObjectSpec.initialPosition[1].toFixed(3)}
              </div>
              <div className="rounded bg-[#1a202b] px-1.5 py-0.5">
                <span className="text-slate-500">Z </span>
                {selectedObjectSpec.initialPosition[2].toFixed(3)}
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => onApproachObject(selectedObjectSpec.id)}
            className="w-full rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300 transition-colors hover:bg-amber-500/20 cursor-pointer"
          >
            {selectedObjectSpec.kind === 'container'
              ? 'Move Above Tray (IK)'
              : 'Align Gripper Above (IK)'}
          </button>
          {selectedObjectSpec.kind !== 'container' && (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onDuplicateObject(selectedObjectSpec.id)}
                  className="flex items-center justify-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-2 py-1 text-xs font-medium text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                >
                  <Copy className="h-3 w-3" /> Duplicate
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveObject(selectedObjectSpec.id)}
                  className="flex items-center justify-center gap-1 rounded border border-red-500/30 bg-red-500/10 px-2 py-1 text-xs font-medium text-red-300 hover:bg-red-500/20 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" /> Delete
                </button>
              </div>
              <p className="text-[11px] leading-snug text-slate-500">
                Drag it on the bench with the mouse (release while moving to throw) · Del key deletes
              </p>
            </>
          )}
        </div>
      )}

      {/* Viewport Guides */}
      <div className="border-b border-white/10 p-2.5 space-y-1">
        <h2 className="text-xs font-semibold tracking-wide text-slate-300">
          Viewport Overlays
        </h2>
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={onToggleJointAxes}
            aria-pressed={showJointAxes}
            className="flex w-full items-center justify-between rounded px-2 py-1 text-xs text-slate-300 hover:bg-white/5 cursor-pointer"
          >
            <span>Joint Coordinate Axes</span>
            {showJointAxes ? (
              <Eye className="h-3.5 w-3.5 text-amber-400" />
            ) : (
              <EyeOff className="h-3.5 w-3.5 text-slate-500" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleWorkspace}
            aria-pressed={showWorkspace}
            className="flex w-full items-center justify-between rounded px-2 py-1 text-xs text-slate-300 hover:bg-white/5 cursor-pointer"
          >
            <span>Workspace Envelope</span>
            {showWorkspace ? (
              <Eye className="h-3.5 w-3.5 text-sky-400" />
            ) : (
              <EyeOff className="h-3.5 w-3.5 text-slate-500" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleGrid}
            aria-pressed={showGrid}
            className="flex w-full items-center justify-between rounded px-2 py-1 text-xs text-slate-300 hover:bg-white/5 cursor-pointer"
          >
            <span>Reference Grid</span>
            {showGrid ? (
              <Eye className="h-3.5 w-3.5 text-sky-400" />
            ) : (
              <EyeOff className="h-3.5 w-3.5 text-slate-500" />
            )}
          </button>
        </div>
      </div>

      {/* Camera Views */}
      <div className="p-2.5 space-y-1.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold tracking-wide text-slate-300">
            Camera View
          </h2>
          <Camera className="h-3.5 w-3.5 text-slate-500" />
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {(['perspective', 'top', 'front', 'side'] as CameraPreset[]).map(
            (preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onSelectCameraPreset(preset)}
                className={`rounded px-2 py-1 text-xs font-medium capitalize transition-colors cursor-pointer ${
                  cameraPreset === preset
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                    : 'bg-[#1a202b] text-slate-300 border border-white/5 hover:bg-[#232b3a]'
                }`}
              >
                {preset}
              </button>
            ),
          )}
        </div>
      </div>
    </aside>
  );
};
