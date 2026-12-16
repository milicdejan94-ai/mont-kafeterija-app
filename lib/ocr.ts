export async function recognizeImage(file:File, progress:(s:string)=>void):Promise<string>{
 const {createWorker}=await import('tesseract.js');
 const img=await createImageBitmap(file);const canvas=document.createElement('canvas');const scale=Math.min(2,4000/Math.max(img.width,img.height));canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale);const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Ne mogu obraditi sliku.');ctx.filter='grayscale(1) contrast(1.5)';ctx.drawImage(img,0,0,canvas.width,canvas.height);img.close();
 const worker=await createWorker('eng+srp',1,{workerPath:'/ocr/worker.min.js',corePath:'/ocr/core',logger:(m:any)=>progress(`${m.status||'OCR'} ${Math.round((m.progress||0)*100)}%`)});try{const r=await worker.recognize(canvas);return r.data.text;}finally{await worker.terminate();}
}
