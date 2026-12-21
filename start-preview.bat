@echo off
title Tekhnolog Ceh - Browser Preview
echo Starting local preview of www/index.html at http://127.0.0.1:4173 ...
start "" "http://127.0.0.1:4173"
node -e "const http=require('http'),fs=require('fs'),path=require('path'),root=path.resolve('www'),m={'.html':'text/html;charset=utf-8','.js':'application/javascript;charset=utf-8','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.json':'application/json'};http.createServer((q,s)=>{const p=path.join(root,(q.url==='/'?'/index.html':q.url.split('?')[0]));fs.readFile(p,(e,d)=>{if(e){s.writeHead(404);s.end('Not found');return;}s.writeHead(200,{'Content-Type':m[path.extname(p)]||'application/octet-stream'});s.end(d);});}).listen(4173,'127.0.0.1',()=>console.log('Preview running at http://127.0.0.1:4173 (Ctrl+C to stop)'));"
pause
