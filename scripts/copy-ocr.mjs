import {mkdirSync,copyFileSync,readdirSync} from 'node:fs';
mkdirSync('public/ocr/core',{recursive:true});
copyFileSync('node_modules/tesseract.js/dist/worker.min.js','public/ocr/worker.min.js');
for(const file of readdirSync('node_modules/tesseract.js-core')) if(/\.wasm(?:\.js)?$/.test(file))copyFileSync('node_modules/tesseract.js-core/'+file,'public/ocr/core/'+file);
