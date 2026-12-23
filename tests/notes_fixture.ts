import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {gifPresentation} from './gif_presentation_fixture.ts';
export const DATE='20261204000000',EARLIER='20261203000000',LATER='20261205000000';
export const MANUAL='中文备注, 含"引号"\n第二行';
export function pair(root:string,folder:string,date:string,axis='X'){
 const dir=join(root,folder);mkdirSync(dir,{recursive:true});
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>';
 for(const suffix of ['PSD','1-3-Octave'])writeFileSync(join(dir,folder+'_'+date+'_+'+axis+'_'+suffix+'.svg'),svg);
}
export function prepare(root:string){
 writeFileSync(join(root,'drawing.pptx'),gifPresentation(true));
 pair(root,'Z_MACHINE',DATE);pair(root,'Z_MACHINE',DATE,'Y');pair(root,'A_MACHINE',DATE);
 // No matching octave: must not create a notes row.
 writeFileSync(join(root,'Z_MACHINE','Z_MACHINE_'+LATER+'_+Z_PSD.svg'),'<svg/>');
 // Duplicate PSD: ambiguous pair must not create a notes row.
 pair(root,'A_MACHINE',LATER);
 writeFileSync(join(root,'A_MACHINE','A_MACHINE_duplicate_'+LATER+'_+X_PSD.svg'),'<svg/>');
}

