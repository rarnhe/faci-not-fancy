export type Axis = 'X'|'Y'|'Z';
export interface MeasurementKey {folder:string;match:string;timestamp:string;axis:Axis}
export type ChartType = 'psd'|'octave';
export interface SceneMarker {type:ChartType;x:number;y:number}
export interface SceneOverlay {
 key:string;
 label:string;
 color:string|null;
 line:{lineWidth:number|null;lineStyle:string|null};
 marker:SceneMarker[];
}
export interface Bounds {x:number;y:number;width:number;height:number}
export interface Paint {fill:string;outline:string}
export interface DrawingObject {
 type:'image'|'shape';name:string;anchor:string;geometry_source:string;
 bounds_emu:Bounds;rotation_degrees:number;vertices_px:{x:number;y:number}[];
 width_px:number;height_px:number;vertical_geometry:Record<string,unknown>;
 image_part?:string;image_url?:string;image_content_type?:string;picture_crop?:Record<string,string>;
 shape_kind?:'textbox'|'rectangle'|'ellipse'|'other';text?:string;
 alt_text?:{description:string;title:string};colors?:Paint;
 outline_status?:'none'|'unresolved'|'color';outline_width_px?:number|null;
 text_layout?:unknown;
}
export interface Sheet {sheet:string;objects:DrawingObject[]}
export interface Pair {psd:string;octave:string}
export interface DownloadFile {name:string;url:string}
export interface Catalog {
 folder:string;sheet:string;rectangle:string;ellipse:string;identifier:string;search_identifier:string;
 target_kind:'rectangle'|'ellipse';dates:string[];
 pairs:Record<string,Partial<Record<Axis,Pair>>>;
 csv_files:Record<string,Partial<Record<Axis,DownloadFile[]>>>;
 time_descriptions:Record<string,string>;
}
