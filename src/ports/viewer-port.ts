import type {ReferenceName} from '../shared/reference.ts';
export interface ViewerPort {
  start(): Promise<void>;
  layout(): Promise<Response>;
  status(): Promise<Response>;
  catalog(layer: number, index: number, generation: number): Promise<Response>;
  sceneList(): Promise<Response>;
  scenes(mutation?: unknown): Promise<Response>;
  csv(key: string): Promise<Response>;
  asset(url: string): Promise<Response>;
  reference(folder: string, name: ReferenceName): Promise<ArrayBuffer>;
  image(url: string): string;
  profile?(metric: unknown): Promise<Response>;
}
