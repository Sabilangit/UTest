interface PluginRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PluginAction {
  type?: string;
  destinationId?: string | null;
  navigation?: string;
  transition?: {
    type?: string;
    direction?: string;
  } | null;
}

interface PluginReaction {
  trigger?: { type?: string } | null;
  actions?: readonly PluginAction[];
  action?: PluginAction | null;
}

interface PluginSceneNode {
  id: string;
  name: string;
  type: string;
  visible: boolean;
  overlayPositionType?: string;
  absoluteBoundingBox?: PluginRect | null;
  overflowDirection?: string;
  parent?: { id: string; type: string } | null;
  reactions?: readonly PluginReaction[];
  children?: readonly PluginSceneNode[];
  exportAsync?: (settings: {
    format: 'JPG' | 'PNG';
    constraint: { type: 'SCALE'; value: number };
  }) => Promise<Uint8Array>;
}

interface PluginPageNode {
  id: string;
  name: string;
  selection: readonly PluginSceneNode[];
  children: readonly PluginSceneNode[];
  flowStartingPoints?: readonly { nodeId: string; name: string }[];
  loadAsync?: () => Promise<void>;
}

declare const figma: {
  fileKey?: string;
  root: { name: string };
  currentPage: PluginPageNode;
  showUI: (html: string, options?: { width?: number; height?: number; title?: string }) => void;
  ui: {
    postMessage: (msg: unknown) => void;
    onmessage: ((msg: { type: string; [key: string]: unknown }) => void) | null;
  };
  base64Encode: (bytes: Uint8Array) => string;
  closePlugin: (message?: string) => void;
  clientStorage?: {
    getAsync: (key: string) => Promise<unknown>;
    setAsync: (key: string, value: unknown) => Promise<void>;
  };
};

declare const __html__: string;
