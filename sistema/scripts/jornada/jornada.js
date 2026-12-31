const {PrismaClient}=require('@prisma/client');const bcrypt=require('bcrypt');const crypto=require('crypto');const p=new PrismaClient();
const B='http://e2e-api:3001',E='http://e2e-erp:9000';const sleep=ms=>new Promise(r=>setTimeout(r,ms));let falhas=0,n=0;
const ok=(t,c,x)=>{n++;if(!c)falhas++;console.log(c?'OK    ':'FALHOU',t,c?'':JSON.stringify(x)?.slice(0,600))};
const call=async(m,u,b,tk,h={})=>{const r=await fetch(u.startsWith('http')?u:B+u,{method:m,headers:{'Content-Type':'application/json',...(tk?{Authorization:'Bearer '+tk}:{}),...h},body:b===undefined?undefined:JSON.stringify(b)});const t=await r.text();let d;try{d=JSON.parse(t)}catch{d=t}return{s:r.status,d}};
const hook=(b)=>{const raw=JSON.stringify(b);return call('POST','/integrations/antenorapi/webhook',b,null,{'x-webhook-signature':crypto.createHmac('sha256','segredo-teste').update(raw).digest('hex')})};
const st=async id=>(await p.order.findUnique({where:{id}}));const ate=async(f,ms=15000)=>{const t=Date.now();while(Date.now()-t<ms){if(await f())return true;await sleep(400)}return false};
const cpf=()=>{const d=Array.from({length:9},()=>Math.floor(Math.random()*10));for(const k of [10,11]){let s=d.reduce((a,v,i)=>a+v*(k-i),0);d.push((s*10%11)%10)}return d.join('')};
(async()=>{
 const [{db}]=await p.$queryRaw`select current_database() db`;const srv=await p.customer.count();if(srv>50)throw new Error('banco com clientes reais');
 const pw=await bcrypt.hash('teste-123',8);
 for(const [email,role,mod] of [['admin@teste.com','admin',[]],['sep@teste.com','picker',['picking']],['ent@teste.com','driver',['delivery']]])await p.admin.upsert({where:{email},update:{},create:{email,password:pw,name:email,role,moduleAccess:mod}});
 const ent=await p.admin.findUnique({where:{email:'ent@teste.com'}});await p.driver.upsert({where:{adminId:ent.id},update:{},create:{adminId:ent.id,name:'Entregador',phone:'0'}}).catch(e=>console.log('driver',e.message.slice(-200)));
 const log=async e=>{const r=await call('POST','/auth/login',{email:e,password:'teste-123'});if(!r.d.access_token)console.log('login',e,r.s,r.d);return r.d.access_token};
 const adm=await log('admin@teste.com'),sep=await log('sep@teste.com'),drv=await log('ent@teste.com');
 const prods=await p.product.findMany({where:{active:true,syncOption:'SEMPRE',isFractional:false,price:{gte:8,lte:20},erpProductId:{not:null},promotionalPrice:null,saleWeekdays:{equals:[]},OR:[{name:{startsWith:'Arroz'}},{name:{startsWith:'Biscoito'}},{name:{startsWith:'Café'}},{name:{startsWith:'Detergente'}}]},take:4,orderBy:{name:'asc'}});
 const peso=await p.product.findFirst({where:{active:true,syncOption:'SEMPRE',isFractional:true,price:{gte:5,lte:40},erpProductId:{not:null}}});
 const pessoa=await p.pickerPerson.findFirst({where:{name:'Geovanna'}});const ponto=await p.deliveryPoint.findFirst({where:{active:true,cep:{not:null},fee:{gt:0}}});
 ok('dados de teste',prods.length===4&&peso&&pessoa&&ponto,[prods.length,!!peso,!!pessoa,!!ponto]);
 const comprar=async({itens,cupom,retirada,cli})=>{
  if(!cli){const c=cpf();const r=await call('POST','/auth/customer/register',{name:'Cliente Teste',email:c+'@teste.com',cpf:c,whatsapp:'249'+c.slice(0,8),password:'teste-123'});if(r.s>=300)throw new Error('cadastro '+r.s+JSON.stringify(r.d));cli={id:(r.d.user||r.d.customer).id,tk:r.d.access_token}}
  const ad=retirada?null:await p.address.create({data:{customerId:cli.id,street:'Rua T',number:'1',neighborhood:ponto.locality||'Centro',city:'Petrópolis',state:'RJ',zipCode:ponto.cep||ponto.zipCode,deliveryPointCode:ponto.code}});
  const cart=(await call('POST','/cart',{},cli.tk)).d;for(const [pr,q] of itens){const r=await call('POST',`/cart/${cart.id}/items`,{productId:pr.id,quantity:q,allowSubstitution:true},cli.tk);if(r.s>=300)throw new Error('carrinho '+JSON.stringify(r.d))}
  const se=(await call('POST','/checkout/sessions',{cartId:cart.id,idempotencyKey:crypto.randomUUID(),customerId:cli.id},cli.tk)).d.session;
  const dados={customerId:cli.id,couponCode:cupom,...(retirada?{delivery:{mode:'PICKUP'}}:{deliveryAddressId:ad.id,delivery:{mode:'DELIVERY',cep:ad.zipCode,addressId:ad.id,deliveryPointCode:ponto.code}}),ageConfirmed:true};
  const q=await call('POST',`/checkout/sessions/${se.id}/quote`,dados,cli.tk);const f=await call('POST',`/checkout/sessions/${se.id}/confirm`,{...dados,paymentMethod:'PIX'},cli.tk);
  return{cli,q,f,o:f.d.order}};
 const separar=async(o,acoes)=>{const s=await call('POST',`/picker/orders/${o.id}/start`,{personId:pessoa.id},sep);const v=(await call('GET',`/picker/orders/${o.id}`,undefined,sep)).d;const r=[];for(const it of v.task.items){const a=acoes(it);r.push(await call('POST',`/picker/tasks/${v.task.id}/items/${it.id}/${a[0]}`,a[1],sep))}return{s,r,v}};
 const enviar=o=>call('POST',`/picker/orders/${o.id}/send-to-cashier`,{},sep);
 const cupomDe=async(o,num,desc=0)=>{const it=await p.orderItem.findMany({where:{orderId:o.id},include:{product:true}});const L=it.filter(i=>Number(i.fulfilledQuantity)>0).map((i,k)=>({nrItem:k+1,cdProduto:i.product.erpProductId,ean:i.product.ean,qtdFaturada:Number(i.fulfilledQuantity),vlUnitario:Number(i.finalUnitPrice||i.unitPrice),vlTotal:Number(i.finalSubtotal??i.subtotal)}));const v=Math.round((L.reduce((a,l)=>a+l.vlTotal,0)-desc)*100)/100;await call('POST',E+'/_cupom',{dav:o.erpDav,itens:L,faturamento:{faturadoEm:new Date().toISOString(),numeroCupom:num,valorCupom:v,caixaPDV:2,meiosDePagamento:[{descricaoModalidade:'Dinheiro',valor:v}]}});return v};
 const telas=async(o,q)=>{for(const u of ['/admin/orders?view=summary&limit=50','/admin/orders/'+o.id,'/admin/overview?period=day']){const r=await call('GET',u,undefined,adm);if(r.s!==200){ok(q+': admin '+u.split('?')[0].replace(o.id,':id'),false,r);return}}ok(q+': telas do admin abrem',true)};
 const itensPad=[[prods[0],2],[prods[1],1],[prods[2],1]];

 console.log('--- A: entrega, com cupom de desconto, um corte');
 await p.promotionUsage.deleteMany({});await p.promotion.deleteMany({where:{coupons:{some:{code:'TESTE19'}}}});await p.promotion.create({data:{tenantId:'tenant_default',storeId:'store_default',name:'V',type:'COUPON',status:'ACTIVE',startsAt:new Date(Date.now()-1e6),endsAt:new Date(Date.now()+1e9),rules:{create:{condition:{minSubtotal:20},effect:{type:'FIXED_OFF',amount:19}}},coupons:{create:{tenantId:'tenant_default',code:'TESTE19',maxUses:1,maxUsesPerCustomer:1}}}}).catch(()=>{});
 const a=await comprar({itens:[...itensPad,[peso,peso.fractionStep||1]],cupom:'TESTE19'});ok('compra com cupom fecha',a.f.s<300&&!!a.o,a.f.d);
 if(a.o){let o=await st(a.o.id);ok('desconto de 19 gravado e total certo',o.discount===19&&Math.abs(o.total-(o.subtotal+o.delivery-19))<.011,[o.subtotal,o.delivery,o.discount,o.total]);
 ok('total mostrado = cobrado',Math.abs(a.q.d.price.total-o.total)<.011,[a.q.d.price,o.total]);
 ok('DAV chegou',await ate(async()=>(o=await st(o.id)).erpDav),o.status);
 let L=(await call('GET',E+'/_log')).d;const po=L.find(x=>x.m==='POST'&&x.u.endsWith('/pedidos')).b;ok('caixa recebe o desconto na observação e o total sem abater',/^APLICAR DESCONTO DE R\$ 19,00/.test(po.observacao)&&Math.abs(po.valorTotal-(o.total+19))<.011,[po.observacao,po.valorTotal]);
 const re=await comprar({itens:itensPad,cupom:'TESTE19'});ok('cupom de uso único não vale de novo',re.f.s>=400||!re.o?.discount,[re.f.s,re.o?.discount]);
 const lst=(await call('GET','/picker/orders',undefined,sep)).d.find(x=>x.id===o.id);ok('lista do app esconde o DAV',lst.erpDav===null&&lst.hasDav===true,lst.erpDav);
 await telas(o,'antes de separar');
 const s=await separar(o,it=>it.productId===prods[1].id||it.orderItem?.productId===prods[1].id?['missing',{reason:'Produto em falta'}]:['pick',{quantity:Number(it.requestedQuantity),...(( it.productId||it.orderItem?.productId)===peso.id?{finalWeight:Number(it.requestedQuantity)+.05}:{}),method:'MANUAL'}]);
 ok('separação item a item',s.s.s<300&&s.r.every(x=>x.s<300),s.r.filter(x=>x.s>=300).map(x=>x.d));
 const env=await enviar(o);o=await st(o.id);ok('envio ao caixa',env.s<300&&o.status==='READY_FOR_CHECKOUT',env.d);ok('ajuste confirmado no caixa',await ate(async()=>(o=await st(o.id)).erpItemsSync==='SENT'),o.erpItemsSync);
 ok('total depois do corte mantém o desconto',Math.abs(o.total-(o.subtotal+o.delivery-19))<.011,[o.subtotal,o.total]);
 const put=(await call('GET',E+'/_log')).d.filter(x=>x.m==='PUT').at(-1).b;ok('corte e separadora no envio',put.itens.some(i=>i.cancelado&&i.cdProduto===prods[1].erpProductId)&&put.separador?.codigo===pessoa.erpCode,put);
 const v=(await call('GET','/picker/orders/'+o.id,undefined,sep)).d.order;ok('app mostra DAV e "tem que dar"',v.erpDav&&Math.abs((v.total-v.delivery+Math.min(v.discount,v.subtotal))-v.subtotal)<.011,[v.erpDav,v.total,v.discount,v.subtotal]);
 const val=await cupomDe(o,500001,19);const w=await hook({numeroDAV:o.erpDav,statusGeral:'FATURADO_NO_PDV',faturamento:{nrCupom:500001}});o=await st(o.id);ok('cupom sai: pronto para entrega',w.s<300&&o.status==='READY_FOR_DELIVERY',[w,o.status]);
 ok('conferência: cupom bate com o separado',await ate(async()=>p.orderEvent.findFirst({where:{orderId:o.id,type:'order.invoice_reconciled'}})),[val,o.total,o.delivery,await p.orderEvent.findMany({where:{orderId:o.id,type:{contains:'invoice'}},select:{type:true,payload:true}})]);
 const w2=await hook({numeroDAV:o.erpDav,statusGeral:'FATURADO_NO_PDV',faturamento:{nrCupom:500001}});ok('aviso repetido do caixa não duplica',w2.s<300&&await p.orderEvent.count({where:{orderId:o.id,type:'order.invoiced'}})===1,w2);
 const fila=(await call('GET','/driver/available',undefined,drv)).d;ok('entregador vê na fila',JSON.stringify(fila).includes(o.id),fila);
 const tk=await call('POST',`/driver/available/${o.id}/take`,{},drv);const rs=(await call('GET','/driver/routes',undefined,drv)).d;const rt=Array.isArray(rs)&&rs.find(r=>r.stops.some(x=>x.orderId===o.id));ok('entregador pega',tk.s<300&&!!rt,tk.d);
 if(rt){const sp=rt.stops.find(x=>x.orderId===o.id);await call('POST',`/driver/routes/${rt.id}/start`,{},drv);await call('POST',`/driver/routes/${rt.id}/stops/${sp.id}/status`,{status:'ARRIVED'},drv);const en=await call('POST',`/driver/routes/${rt.id}/stops/${sp.id}/status`,{status:'DELIVERED',notes:'Recebido por Teste'},drv);o=await st(o.id);ok('entregue',en.s<300&&['DELIVERED','COMPLETED'].includes(o.status),[en.d,o.status])}
 const meu=await call('GET','/orders/'+o.id,undefined,a.cli.tk);ok('cliente vê o pedido, sem registros internos',meu.s===200&&!/invoiced_early/.test(JSON.stringify(meu.d)),meu.s);await telas(o,'depois de entregue');}

 console.log('--- B: retirada, passou no caixa ainda em separação, vincular');
 const b=await comprar({itens:itensPad,retirada:true});ok('compra para retirada',!!b.o,b.f.d);
 if(b.o){let o;await ate(async()=>(o=await st(b.o.id)).erpDav);await separar(o,it=>['pick',{quantity:Number(it.requestedQuantity),method:'MANUAL'}]);await cupomDe(o,500002);
 const antes=await p.notification.count().catch(()=>0);const w=await hook({numeroDAV:o.erpDav,statusGeral:'FATURADO_NO_PDV',faturamento:{nrCupom:500002}});ok('aviso aceito, continua em separação',w.s<300&&(await st(o.id)).status==='PICKING',w);
 const d=(await call('GET','/admin/orders/'+o.id,undefined,adm)).d;const li=(await call('GET','/admin/orders?view=summary&limit=50',undefined,adm)).d.find(x=>x.id===o.id);const ov=(await call('GET','/admin/overview?period=day',undefined,adm)).d;
 ok('admin avisa nos três lugares',d.earlyReceipt?.number===500002&&li.earlyReceipt&&ov.operation.alerts.some(x=>x.orderId===o.id),[d.earlyReceipt,li.earlyReceipt,ov.operation.alerts]);
 const neg=await call('POST',`/admin/orders/${o.id}/link-receipt`,{},sep);ok('separador não pode vincular',neg.s===403||neg.s===401,neg.s);
 const l=await call('POST',`/admin/orders/${o.id}/link-receipt`,{},adm);o=await st(o.id);ok('vincular: pronto para retirada',l.s<300&&o.status==='READY_FOR_PICKUP'&&!l.d.earlyReceipt,[l.s,l.d.message,o.status]);
 ok('conferência do cupom roda',await ate(async()=>p.orderEvent.findFirst({where:{orderId:o.id,type:'order.invoice_reconciled'}})));
 const fi=await call('POST',`/picker/orders/${o.id}/finish`,{},sep);ok('conclui normalmente',fi.s<300&&(await st(o.id)).status==='COMPLETED',fi.d);await telas(o,'depois de vincular')}

 console.log('--- C: passou no caixa antes, mas o separador envia pelo app');
 const c=await comprar({itens:itensPad,retirada:true});{let o;await ate(async()=>(o=await st(c.o.id)).erpDav);await separar(o,it=>['pick',{quantity:Number(it.requestedQuantity),method:'MANUAL'}]);await cupomDe(o,500003);ok('consulta periódica avisa sem webhook',await ate(async()=>p.orderEvent.findFirst({where:{orderId:o.id,type:'order.invoiced_early'}}),25000));const e=await enviar(o);ok('envio ainda funciona',e.s<300,e.d);ok('não fica preso no caixa',await ate(async()=>(await st(o.id)).status==='READY_FOR_PICKUP',25000),(await st(o.id)).status);ok('um cupom só',await p.orderEvent.count({where:{orderId:o.id,type:'order.invoiced'}})===1)}

 console.log('--- D: troca, item incluído e cancelamentos');
 const d=await comprar({itens:itensPad});{let o;await ate(async()=>(o=await st(d.o.id)).erpDav);const v=await separar(o,it=>(it.productId||it.orderItem?.productId)===prods[1].id?['substitute',{substituteProductId:prods[3].id,quantity:1,reason:'Troca'}]:['pick',{quantity:Number(it.requestedQuantity),method:'MANUAL'}]);ok('troca de produto',v.r.every(x=>x.s<300),v.r.filter(x=>x.s>=300).map(x=>x.d));
 const ad=await call('POST',`/picker/orders/${o.id}/add-item`,{productId:peso.id,quantity:peso.fractionStep||1},sep);ok('incluir item',ad.s<300,ad.d);const vv=(await call('GET','/picker/orders/'+o.id,undefined,sep)).d;for(const it of vv.task.items.filter(i=>i.status==='PENDING'))await call('POST',`/picker/tasks/${vv.task.id}/items/${it.id}/pick`,{quantity:Number(it.requestedQuantity),method:'MANUAL'},sep);
 const e=await enviar(o);const put=(await call('GET',E+'/_log')).d.filter(x=>x.m==='PUT').at(-1)?.b;ok('item incluído vai com preço e EAN',e.s<300&&put.itens.some(i=>i.cdProduto===peso.erpProductId&&i.precoUnitario>0&&i.cdEAN),[e.d?.message,put?.itens]);
 const w=await hook({numeroDAV:o.erpDav,statusGeral:'CANCELADO_NO_PDV'});ok('cancelado no caixa cancela aqui',w.s<300&&(await st(o.id)).status==='CANCELLED',w)}
 const f=await comprar({itens:itensPad});{await ate(async()=>(await st(f.o.id)).erpDav);const r=await call('POST',`/admin/orders/${f.o.id}/status`,{status:'CANCELLED',reason:'teste'},adm);ok('cancelar pelo admin',r.s<300&&(await st(f.o.id)).status==='CANCELLED',r.d);const pr=await call('GET',`/admin/orders/${f.o.id}/pdv-receipt`,undefined,adm);ok('consulta ao caixa no cancelamento',pr.d.state==='NONE',pr)}

 console.log('--- E: cortes deixam menos produto que o desconto');
 await p.coupon.updateMany({where:{code:'TESTE19'},data:{maxUses:9,maxUsesPerCustomer:9}});const g=await comprar({itens:itensPad,cupom:'TESTE19',retirada:true});{let o;await ate(async()=>(o=await st(g.o.id)).erpDav);await separar(o,it=>(it.productId||it.orderItem?.productId)===prods[1].id?['pick',{quantity:1,method:'MANUAL'}]:['missing',{reason:'Produto em falta'}]);await enviar(o);o=await st(o.id);ok('total nunca fica negativo',o.total>=0&&o.total===Math.max(0,Math.round((o.subtotal-19)*100)/100),[o.subtotal,o.discount,o.total])}
 console.log(`RESULTADO: ${n-falhas} de ${n} certas`);
})().catch(e=>{console.log('ERRO',(e.message.length>900?e.message.slice(-500):e.stack.slice(0,700)))}).finally(()=>process.exit(falhas?1:0))
