// Run with Node 24. All provider calls are intercepted in this process.
import { transcribe } from '../../supabase/functions/_shared/llm.ts';
import assert from 'node:assert/strict';
const env={GROQ_API_KEY:'test',GEMINI_API_KEY:'test',KRIO_LISTENER_URL:'https://sandbox.invalid',KRIO_LISTENER_KEY:'test'};
globalThis.Deno={env:{get:k=>env[k]}};
const f=new File([new Uint8Array(100)],'qa.wav',{type:'audio/wav'});
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const line='Sold two bags of rice for 500 leones Orange Money';
for(const match of [true,false]){
const prompts=[];
globalThis.fetch=async (url,params)=>{
 if(url.startsWith(env.KRIO_LISTENER_URL))return new Promise((resolve,reject)=>params.signal.addEventListener('abort',()=>reject(Error('cancelled'))));
 if(url.includes('/audio/transcriptions')){
   prompts.push(params.body.get('prompt'));await wait(180);
   return Response.json({text:line});
 }
 prompts.push(JSON.parse(params.body).contents[0].parts[1].text);
 await wait(300);
 return Response.json({candidates:[{content:{parts:[{text:match?line:line.replace('500','1700')}]}}]});
};
const start=performance.now();
const answer=await transcribe(f,'en');
const elapsed=Math.round(performance.now()-start);
assert.equal(prompts.length,2);assert.ok(prompts.every(p=>p&&!/\d/.test(p)));assert.equal(answer.text,line);
if(!match)assert.equal(answer.alt,line.replace('500','1700'));
console.log('Simulated listeners 180 ms, 300 ms and stalled. Match:',match,'Elapsed ms:',elapsed,'alternate retained:',!!answer.alt);
}