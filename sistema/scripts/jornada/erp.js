// Caixa/ERP de mentira: guarda os pedidos e o cupom que o teste mandar.
const http=require('http');const P={};let n=900000;const log=[];
http.createServer((q,r)=>{let t='';q.on('data',d=>t+=d).on('end',()=>{const b=t?JSON.parse(t):{};const u=q.url.split('?')[0];const j=(c,o)=>{r.statusCode=c;r.setHeader('Content-Type','application/json');r.end(JSON.stringify(o))};
const find=k=>Object.values(P).find(p=>p.cdEcomPedido==k||p.numeroDAV==k);
if(u==='/_log')return j(200,log);
if(u==='/_cupom'){const p=find(b.dav);p.faturamento=b.faturamento;p.itensCupom=b.itens;return j(200,{})}
log.push({m:q.method,u,b});
if(q.method==='POST'&&u==='/api/integracao/pedidos'){const p={...b,cdPedido:String(++n),numeroDAV:String(n)};P[n]=p;return j(200,{sucesso:true,cdPedido:p.cdPedido,numeroDAV:p.numeroDAV,cdEcomPedido:b.cdEcomPedido,valorTotal:b.valorTotal,idempotente:false})}
const m=u.match(/^\/api\/integracao\/pedidos\/([^/]+)\/(.+)$/);const p=m&&find(decodeURIComponent(m[1]));
if(m&&!p)return j(404,{});
if(m&&m[2]==='itens'&&q.method==='PUT'){if(p.faturamento)return j(409,{});p.put=b;return j(200,{sucesso:true,separadorGravado:true})}
if(m&&m[2]==='status-pdv')return j(200,{cdPedido:p.cdPedido,numeroDAV:p.numeroDAV,cdEcomPedido:p.cdEcomPedido,statusGeral:p.faturamento?'FATURADO_NO_PDV':'AGUARDANDO_PDV',...(p.faturamento?{faturamento:p.faturamento}:{})});
if(m&&/itens/.test(m[2]))return p.itensCupom?j(200,{itens:p.itensCupom,sucesso:true}):j(404,{});
j(u==='/api/integracao/version'||/health|version/.test(u)?200:404,{})})}).listen(9000)
