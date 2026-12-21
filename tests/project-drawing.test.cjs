const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const D=require('../www/project-drawing.js'),C=require('../www/composer-core.js');
const photo='data:image/jpeg;base64,AAAA',other='data:image/jpeg;base64,BBBB';
let s={photoDataUrl:photo,drawingMemory:null,aiMessages:[{text:'old'}],thickness:2};
let p=D.plan(s,'Проверь гиб');assert.equal(p.photo.dataUrl,photo);assert.equal(p.memory,null);
assert.equal(D.requestContext('Построй проект по чертежу.','chat'),'project');assert.equal(D.requestContext('Перечитай чертёж проекта.','chat'),'project');assert.equal(D.requestContext('Привет','chat'),'chat');assert.equal(D.requestContext('Проверь допуск','auto'),'auto');
assert(D.instructions(p).includes('<drawing_memory>'));
const parsed=D.parseResponse('Ответ <drawing_memory>A=30 мм. Радиус неразборчив.</drawing_memory>',p);assert.equal(parsed.reply,'Ответ');assert.equal(parsed.memory.photoKey,D.key(photo));
s.drawingMemory=parsed.memory;
const saved=JSON.parse(JSON.stringify(s));p=D.plan(saved,'Проверь гиб');assert.equal(p.photo,null);assert.equal(p.memory.text,parsed.memory.text);
assert(D.instructions(p).includes('A=30 мм'));
p=D.plan(saved,'Перечитай чертёж');assert.equal(p.photo.dataUrl,photo);
assert.equal(D.parseResponse('Не прочитал',p).memory,null);
assert.equal(D.parseResponse('<drawing_memory>a</drawing_memory><drawing_memory>b</drawing_memory>',p).memory,null);
assert.equal(D.parseResponse('<drawing_memory>x</drawing_memory>',D.plan(saved,'Проверь')).memory,null);
D.clearChat(saved);assert.deepEqual(saved.aiMessages,[]);assert.equal(saved.photoDataUrl,photo);assert.equal(saved.thickness,2);assert.equal(D.memoryFor(saved).text,parsed.memory.text);
D.replacePhoto(saved,other);assert.equal(saved.drawingMemory,null);assert.equal(D.plan(saved,'Проверь').photo.dataUrl,other);
D.replacePhoto(saved,'');assert.equal(D.plan(saved,'Проверь').photo,null);
const img={kind:'image',name:'temporary.jpg',dataUrl:other},files=Array(4).fill(img);
const parts=C.openAiContent('Проверь',files,{kind:'image',name:'Проект.jpg',dataUrl:photo});
assert.equal(parts.length,6);assert.equal(parts[1].image_url.url,photo);
assert.equal(C.geminiParts('Проверь',[],{kind:'image',name:'Проект.jpg',dataUrl:photo}).length,2);
assert.equal(C.openAiContent('Проверь',[]),'Проверь');
const html=fs.readFileSync(path.join(__dirname,'../www/index.html'),'utf8');
for(const id of ['ai-clear-chat','drawing-memory-details','drawing-memory-text','drawing-photo-info','ai-drawing-status'])assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id);
assert(!html.includes('id="ai-attach-project-photo"'));assert(html.includes('persistDrawingMemory()'));assert(html.includes('D.key(state.photoDataUrl)!==drawing.key'));
new vm.Script(fs.readFileSync(path.join(__dirname,'../www/project-drawing.js'),'utf8'));
console.log('PASS: project drawing persistence, automatic first read, cached memory, explicit reread, replacement, isolated attachments and chat clearing');

const followup='Построй скобу целиком. Все виды, разрезы и развёртку рассматривай как изображения одной детали. Сопоставь проекции между собой.';
const cached={photoDataUrl:photo,drawingMemory:{photoKey:D.key(photo),text:'Неполное чтение чертежа'}};
assert.equal(D.isBuildRequest(followup),true,'follow-up with engineering views must go to drawing CAD');
assert.equal(D.requestContext(followup,'chat'),'project');
assert.equal(D.plan(cached,followup).photo.dataUrl,photo,'never replace the original with cached memory in this build');
assert.equal(D.isBuildRequest('Сопоставь проекции.\nПострой скобу.'),true);
assert.equal(D.isBuildRequest('Построй развёртку по размерам 30 и 40 мм'),false,'manual dimension task is not a photo build');
assert.equal(D.isBuildRequest('Объясни как построить проект по чертежу'),false);
assert.equal(D.plan(cached,'Проверь гиб').photo,null);
console.log('PASS: drawing build follow-up recognizes engineering projections and reattaches original');

// A wide section must fit wholly within an overlapping crop; 52% tiles split it.
const regions=D.detailRegions(2000,1500);
assert.equal(regions.length,4);
assert(regions.some(r=>r.x<=200&&r.y<=225&&r.x+r.w>=1200&&r.y+r.h>=675));
assert(regions.every(r=>r.x>=0&&r.y>=0&&r.x+r.w<=2000&&r.y+r.h<=1500));
const hi=C.openAiContent('Построй',[],{dataUrl:photo},true);
assert.deepEqual(hi[1].image_url,{url:photo,detail:'high'});
assert.equal(C.openAiContent('Привет',[],{dataUrl:photo})[1].image_url.detail,undefined);

// Confirmed geometry belongs to the main constructor, without the old second workspace.
assert.doesNotMatch(html,/id="open-saved-cad"|id="sheet-cad-card"|drawing-cad-active/);
assert.match(html,/syncProject\(state,applied.sheetCadDocument\)/);
assert.match(html,/function openSavedCad\(/);
assert.match(html,/persistWorkspace\(true\).*?\n[\s\S]{0,900}openSavedCad\(\)/);
