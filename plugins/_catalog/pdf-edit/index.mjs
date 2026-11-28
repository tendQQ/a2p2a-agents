/**
 * pdf-edit：合并 / 拆页 / 旋转 / 文字水印 / 填表单（pdf-lib，MIT）。
 *
 * 中文这一条是**实测**的（见 backend-lab\out\pdf-proof\ + 报告）：
 *   · pdf-lib 的标准字体是 WinAnsi，`drawText('深…')` 直接抛
 *     "WinAnsi cannot encode 深 (0x6df1)" —— 所以中文必须嵌字体。
 *   · 嵌字体要 `@pdf-lib/fontkit`（pdf-lib 不自带）。**只吃单体 TTF**：
 *     `simhei.ttf` / `Deng.ttf` 可以（subset 后整份 PDF 从 854 B 涨到 3.4 KB / 6.9 KB）；
 *     `msyh.ttc`（字体集合）会抛 `_this.font.createSubset is not a function` —— TTC 不支持。
 *   没有可用 TTF 时，**中文水印当场拒绝**（会明说原因），绝不画出一堆方块糊过去。
 *
 * 拆页按 1 开始的行号/页码口径（和第几页一致，不从 0 数）。
 */
import {t} from '../../src/i18n.mjs';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {degrees, PDFDocument, rgb, StandardFonts} from 'pdf-lib';

import {tool} from '../../src/tool-helper.mjs';
import {ensureParent, fileBytes, refuseOverwrite, resolveInside, resolveWorkspaceRoot} from '../../src/plugin-guard.mjs';

/** 可嵌入 PDF 的中文字体（都要**单体 TTF**；.ttc 不支持）。可用 SHEN_PDF_FONT 或 config.fontFile 覆盖。 */
const CJK_TTF=['C:/Windows/Fonts/simhei.ttf','C:/Windows/Fonts/Deng.ttf','C:/Windows/Fonts/msyhbd.ttf',
 'C:/Windows/Fonts/simsun.ttc','/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttf'];
const HAS_CJK=/[\u3400-\u9fff\uf900-\ufaff]/;

export function resolveCjkTtf(configured){
 const explicit=String(configured||process.env.SHEN_PDF_FONT||'').trim();
 const defaults=process.platform==='win32'?CJK_TTF:CJK_TTF.filter(file=>file.startsWith('/'));
 const candidates=explicit?[explicit,...defaults]:defaults;
 // .ttc 是字体集合：fontkit 的 subset 不认（实测抛 createSubset is not a function），所以这里就排掉
 return candidates.find(file=>/\.ttf$/i.test(file)&&existsSync(file))||'';
}

/** '1-3,5' → [0,1,2,4]（0 基索引）。越界/写歪就报错，不静默纠正。 */
export function parsePageRange(spec,total){
 const text=String(spec==null?'':spec).trim();
 if(!text)throw new Error(t('plugin.pdf-edit.parse-page-range.pages-empty-use-based'));
 if(/^all$/i.test(text))return Array.from({length:total},(_,index)=>index);
 const pages=[];
 for(const part of text.split(',')){
  const piece=part.trim();
  if(!piece)continue;
  const match=piece.match(/^(\d+)\s*(?:-\s*(\d+))?$/);
  if(!match)throw new Error(t('plugin.pdf-edit.parse-page-range.invalid-page-range-arg1', {arg1: `${JSON.stringify(piece)}`}));
  const start=Number(match[1]);
  const end=match[2]==null?start:Number(match[2]);
  if(start<1||end<1)throw new Error(t('plugin.pdf-edit.parse-page-range.page-numbers-start-arg1', {arg1: `${JSON.stringify(piece)}`}));
  if(start>end)throw new Error(t('plugin.pdf-edit.parse-page-range.reversed-range-arg1-start', {arg1: `${JSON.stringify(piece)}`}));
  if(end>total)throw new Error(t('plugin.pdf-edit.parse-page-range.page-range-exceeds-document', {arg1: `${JSON.stringify(piece)}`, total: `${total}`}));
  for(let page=start;page<=end;page++)if(!pages.includes(page-1))pages.push(page-1);
 }
 if(!pages.length)throw new Error(t('plugin.pdf-edit.parse-page-range.range-selects-no-pages', {arg1: `${JSON.stringify(text)}`}));
 return pages;
}

function parseColor(value,fallback={r:0.85,g:0.15,b:0.15}){
 const text=String(value||'').trim();
 if(!text)return fallback;
 const hex=text.match(/^#?([0-9a-f]{6})$/i);
 if(hex){
  const int=parseInt(hex[1],16);
  return {r:((int>>16)&255)/255,g:((int>>8)&255)/255,b:(int&255)/255};
 }
 throw new Error(t('plugin.pdf-edit.parse-color.invalid-color-text-expected', {text: `${text}`}));
}

/** 读一份 PDF：找不到 / 不是 PDF / 加密，三种情况分别说清楚。 */
async function loadPdf(file){
 const bytes=readFileSync(file);
 if(bytes[0]!==0x25||bytes[1]!==0x50||bytes[2]!==0x44||bytes[3]!==0x46){
  throw new Error(t('plugin.pdf-edit.load-pdf.pdf-first-four-bytes', {file: `${file}`}));
 }
 try{
  return await PDFDocument.load(bytes,{ignoreEncryption:false,updateMetadata:false});
 }catch(error){
  const message=String(error?.message||error);
  if(/encrypt/i.test(message))throw new Error(t('plugin.pdf-edit.load-pdf.pdf-lib-cannot-open', {file: `${file}`}));
  throw new Error(t('plugin.pdf-edit.load-pdf.pdf-lib-could-open', {file: `${file}`, arg2: `${message.slice(0,160)}`}));
 }
}

async function savePdf(doc,out){
 const bytes=await doc.save();
 writeFileSync(out,Buffer.from(bytes));
 return bytes.length;
}

export default {
 async setup(api){
  let fontkit=null;
  try{
   const mod=await import('@pdf-lib/fontkit');
   fontkit=mod.default||mod;
  }catch{
   api.log('warn','没装 @pdf-lib/fontkit：英文水印照用，中文水印会当场拒绝（WinAnsi 编不了汉字）');
  }
  const configuredFont=String(api.config.fontFile||'');
  const cjkFont=resolveCjkTtf(configuredFont);
  const defaultSize=Number(api.config.fontSize)||42;
  const defaultOpacity=api.config.opacity==null?0.25:Number(api.config.opacity);

  if(fontkit&&cjkFont)api.log('info',`可嵌中文字体：${cjkFont}`);
  else if(fontkit)api.log('warn','没找到可嵌入的中文 TTF（.ttc 不行）：中文水印会被拒绝，英文照用');

  /** 给一份文档装上 fontkit + 中文 TTF（缓存字节，一次调用只读一次盘）。 */
  let fontBytes=null;
  const embedCjk=async(doc)=>{
   if(!fontkit)throw new Error(t('plugin.pdf-edit.embed-cjk.watermarks-han-characters-require'));
   if(!cjkFont)throw new Error(t('plugin.pdf-edit.embed-cjk.no-standalone-ttf-han')+
    t('plugin.pdf-edit.embed-cjk.set-plugin-config-font-file'));
   doc.registerFontkit(fontkit);
   if(!fontBytes)fontBytes=readFileSync(cjkFont);
   return {font:await doc.embedFont(fontBytes,{subset:true}),file:cjkFont};
  };

  api.registerTool({...tool('pdf_merge','Merge PDFs into one file, page order preserved.',
   {inputs:{type:'array',items:{type:'string'}},out:{type:'string'},overwrite:{type:'boolean'}},['inputs','out'],
   async(args,exec)=>{
    const root=resolveWorkspaceRoot(exec);
    const inputs=(args.inputs||[]).map((item,index)=>resolveInside(root,item,{label:`inputs[${index}]`,mustExist:true}));
    if(!inputs.length)throw new Error(t('plugin.pdf-edit.setup.inputs-empty-provide-least'));
    if(inputs.length===1)throw new Error(t('plugin.pdf-edit.setup.merging-requires-least-two'));
    const out=resolveInside(root,args.out,{label:'out'});
    refuseOverwrite(out,{overwrite:args.overwrite===true});
    ensureParent(out);
    const target=await PDFDocument.create();
    const rows=[];
    for(const file of inputs){
     const source=await loadPdf(file);
     const pages=await target.copyPages(source,source.getPageIndices());
     for(const page of pages)target.addPage(page);
     rows.push({file,pages:source.getPageCount()});
    }
    const bytes=await savePdf(target,out);
    return {ok:true,path:out,inputs:rows,pages:target.getPageCount(),bytes};
   }),scope:'both'});

  api.registerTool({...tool('pdf_split','Extract or split pages by ranges (1-based) into new PDFs.',
   {path:{type:'string'},out:{type:'string'},pages:{type:'string'},ranges:{type:'array',items:{type:'string'}},
    overwrite:{type:'boolean'}},['path'],async(args,exec)=>{
    const root=resolveWorkspaceRoot(exec);
    const source=resolveInside(root,args.path,{label:'path',mustExist:true});
    const doc=await loadPdf(source);
    const total=doc.getPageCount();
    const wantsMultiple=Array.isArray(args.ranges)&&args.ranges.length>0;
    if(wantsMultiple&&String(args.pages||'').trim())throw new Error(t('plugin.pdf-edit.setup.use-only-one-pages'));
    if(wantsMultiple){
     if(!String(args.out||'').trim())throw new Error(t('plugin.pdf-edit.setup.ranges-supply-out-filename'));
     const prefixOut=resolveInside(root,args.out,{label:'out'});
     ensureParent(prefixOut);
     const base=prefixOut.replace(/\.pdf$/i,'');
     const files=[];
     for(let index=0;index<args.ranges.length;index++){
      const indices=parsePageRange(args.ranges[index],total);
      const piece=await PDFDocument.create();
      const pages=await piece.copyPages(doc,indices);
      for(const page of pages)piece.addPage(page);
      const file=`${base}-${index+1}.pdf`;
      refuseOverwrite(file,{overwrite:args.overwrite===true});
      const bytes=await savePdf(piece,file);
      files.push({path:file,range:String(args.ranges[index]),pages:indices.length,bytes});
     }
     return {ok:true,mode:'ranges',source,total,files};
    }
    const out=resolveInside(root,args.out,{label:'out'});
    refuseOverwrite(out,{overwrite:args.overwrite===true});
    ensureParent(out);
    const indices=parsePageRange(args.pages,total);
    const piece=await PDFDocument.create();
    const pages=await piece.copyPages(doc,indices);
    for(const page of pages)piece.addPage(page);
    const bytes=await savePdf(piece,out);
    return {ok:true,mode:'pages',path:out,source,total,pages:indices.map(index=>index+1),bytes};
   }),scope:'both'});

  api.registerTool({...tool('pdf_rotate','Rotate pages of a PDF (90/180/270) and save a new file.',
   {path:{type:'string'},out:{type:'string'},degrees:{type:'integer'},pages:{type:'string'},
    overwrite:{type:'boolean'}},['path','out','degrees'],async(args,exec)=>{
    const root=resolveWorkspaceRoot(exec);
    const source=resolveInside(root,args.path,{label:'path',mustExist:true});
    const out=resolveInside(root,args.out,{label:'out'});
    refuseOverwrite(out,{overwrite:args.overwrite===true});
    ensureParent(out);
    const angle=Number(args.degrees);
    if(![90,180,270,-90,-180,-270].includes(angle))throw new Error(t('plugin.pdf-edit.setup.degrees-must-got-arg1', {arg1: `${JSON.stringify(args.degrees)}`}));
    const doc=await loadPdf(source);
    const total=doc.getPageCount();
    const indices=args.pages?parsePageRange(args.pages,total):doc.getPageIndices();
    for(const index of indices)doc.getPages()[index].setRotation(degrees(((angle%360)+360)%360));
    const bytes=await savePdf(doc,out);
    const angles=indices.map(index=>doc.getPages()[index].getRotation().angle);
    return {ok:true,path:out,source,pages:indices.map(index=>index+1),degrees:angles,
     note:angles.every(value=>value===(((angle%360)+360)%360))?'':t('plugin.pdf-edit.setup.some-pages-did-have'),bytes};
   }),scope:'both'});

  api.registerTool({...tool('pdf_watermark','Stamp a text watermark (CJK font embedded) onto PDF pages.',
   {path:{type:'string'},out:{type:'string'},text:{type:'string'},font_size:{type:'integer'},
    opacity:{type:'number'},color:{type:'string'},angle:{type:'number'},pages:{type:'string'},
    overwrite:{type:'boolean'}},['path','out','text'],async(args,exec)=>{
    const root=resolveWorkspaceRoot(exec);
    const source=resolveInside(root,args.path,{label:'path',mustExist:true});
    const out=resolveInside(root,args.out,{label:'out'});
    const text=String(args.text??'').trim();
    if(!text)throw new Error(t('plugin.pdf-edit.setup.text-cannot-empty-provide'));
    if(text.length>200)throw new Error(t('plugin.pdf-edit.setup.watermark-too-long-arg1', {arg1: `${text.length}`}));
    refuseOverwrite(out,{overwrite:args.overwrite===true});
    ensureParent(out);
    const size=args.font_size==null?defaultSize:Number(args.font_size);
    if(!Number.isFinite(size)||size<4||size>400)throw new Error(t('plugin.pdf-edit.setup.invalid-font-size-arg1', {arg1: `${args.font_size}`}));
    const opacity=args.opacity==null?defaultOpacity:Number(args.opacity);
    if(!Number.isFinite(opacity)||opacity<=0||opacity>1)throw new Error(t('plugin.pdf-edit.setup.invalid-opacity-arg1-greater', {arg1: `${args.opacity}`}));
    const color=parseColor(args.color);
    const angle=args.angle==null?45:Number(args.angle);
    if(!Number.isFinite(angle)||Math.abs(angle)>360)throw new Error(t('plugin.pdf-edit.setup.invalid-angle-arg1', {arg1: `${args.angle}`}));
    const doc=await loadPdf(source);
    const total=doc.getPageCount();
    const indices=args.pages?parsePageRange(args.pages,total):doc.getPageIndices();
    const cjk=HAS_CJK.test(text);
    const before=fileBytes(source);
    let fontInfo=null;
    let font;
    if(cjk){
     const embedded=await embedCjk(doc);
     font=embedded.font;
     fontInfo=embedded.file;
    }else{
     font=await doc.embedFont(StandardFonts.Helvetica);
     fontInfo=t('plugin.pdf-edit.setup.built-helvetica-font-embedding');
    }
    for(const index of indices){
     const page=doc.getPages()[index];
     const {width,height}=page.getSize();
     const textWidth=font.widthOfTextAtSize(text,size);
     page.drawText(text,{x:Math.max(8,(width-textWidth)/2),y:height/2,size,font,
      color:rgb(color.r,color.g,color.b),opacity,rotate:degrees(angle)});
    }
    const bytes=await savePdf(doc,out);
    return {ok:true,path:out,source,pages:indices.map(index=>index+1),text,font:fontInfo,
     cjk_embedded:cjk,bytes_before:before,bytes_after:bytes,bytes_growth:bytes-before,
     note:cjk?t('plugin.pdf-edit.setup.han-characters-use-embedded'):t('plugin.pdf-edit.setup.english-watermark-uses-built')};
   }),scope:'both'});

  api.registerTool({...tool('pdf_fill_form','Fill AcroForm text/checkbox fields by name and save a new PDF.',
   {path:{type:'string'},out:{type:'string'},fields:{type:'object'},flatten:{type:'boolean'},
    overwrite:{type:'boolean'}},['path','out','fields'],async(args,exec)=>{
    const root=resolveWorkspaceRoot(exec);
    const source=resolveInside(root,args.path,{label:'path',mustExist:true});
    const out=resolveInside(root,args.out,{label:'out'});
    const fields=args.fields;
    if(!fields||typeof fields!=='object'||Array.isArray(fields))throw new Error(t('plugin.pdf-edit.setup.fields-must-object-mapping'));
    const names=Object.keys(fields);
    if(!names.length)throw new Error(t('plugin.pdf-edit.setup.fields-empty-provide-least'));
    refuseOverwrite(out,{overwrite:args.overwrite===true});
    ensureParent(out);
    const doc=await loadPdf(source);
    const form=doc.getForm();
    const available=form.getFields().map(field=>({name:field.getName(),type:field.constructor.name}));
    if(!available.length)throw new Error(t('plugin.pdf-edit.setup.pdf-has-no-acro-form'));
    // ★ 中文字段值：字段的默认外观字体是内置 Helvetica（WinAnsi），**doc.save() 时才炸**
    //   （"WinAnsi cannot encode 深"）——所以先嵌一个中文 TTF，再用它刷外观流。
    let appearanceFont=null;
    let appearanceFontInfo='';
    if(names.some(name=>HAS_CJK.test(String(fields[name]??'')))){
     const embedded=await embedCjk(doc);
     appearanceFont=embedded.font;
     appearanceFontInfo=embedded.file;
    }
    const applied=[];
    for(const name of names){
     const target=available.find(row=>row.name===name);
     if(!target)throw new Error(t('plugin.pdf-edit.setup.unknown-form-field-name', {name: `${name}`, arg2: `${available.map(row=>`${row.name}(${row.type})`).join('、')}`}));
     const field=form.getField(name);
     const value=fields[name];
     if(target.type==='PDFTextField'){
      field.setText(String(value??''));
      if(appearanceFont)field.updateAppearances(appearanceFont);
      applied.push({name,type:target.type,value:String(value??'')});
     }else if(target.type==='PDFCheckBox'){
      const on=value===true||value==='true'||value===1;
      if(on)field.check();else field.uncheck();
      applied.push({name,type:target.type,value:on});
     }else if(target.type==='PDFDropdown'||target.type==='PDFRadioGroup'||target.type==='PDFOptionList'){
      field.select(String(value));
      applied.push({name,type:target.type,value:String(value)});
     }else{
      throw new Error(t('plugin.pdf-edit.setup.filling-field-type-supported', {name: `${name}`, arg2: `${target.type}`}));
     }
    }
    if(args.flatten===true){
     // flatten() 默认自己刷一遍外观（用默认字体）→ 有中文时又会炸，所以先按我们的字体刷完再 flatten
     if(appearanceFont)form.updateFieldAppearances(appearanceFont);
     form.flatten({updateFieldAppearances:false});
    }
    const bytes=await savePdf(doc,out);
    return {ok:true,path:out,source,applied,flattened:args.flatten===true,available,
     font:appearanceFontInfo||t('plugin.pdf-edit.setup.built-form-field-font'),bytes};
   }),scope:'both'});

  api.log('info',`已挂 5 个 PDF 工具（中文水印${cjkFont?'可嵌 '+cjkFont:'不可用：没找到单体中文 TTF'}）`);
  return () => {};
 },
};
