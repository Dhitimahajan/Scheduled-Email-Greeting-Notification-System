// Run a real, single-member MongoDB replica set on loopback. Data stays in .local across restarts.
const fs=require('fs');
const path=require('path');
const crypto=require('crypto');
const {MongoMemoryReplSet}=require('mongodb-memory-server-core');
const root=path.join(__dirname,'..');
const local=path.join(root,'.local');
process.env.MONGOMS_DOWNLOAD_DIR ||= path.join(local,'binaries');
async function main(){
  fs.mkdirSync(path.join(local,'database'),{recursive:true});
  const secretPath=path.join(local,'keys.env');
  if(!fs.existsSync(secretPath)){
    const names=['JWT_ACCESS_SECRET','JWT_REFRESH_SECRET','UNSUBSCRIBE_SECRET'];
    fs.writeFileSync(secretPath,names.map(n=>n+'='+crypto.randomBytes(48).toString('hex')).join('\n'),{flag:'wx',mode:0o600});
  }
  require('dotenv').config({path:path.join(root,'.env'),quiet:true});
  require('dotenv').config({path:secretPath,quiet:true});
  const db=await MongoMemoryReplSet.create({binary:{version:'8.0.16'},instanceOpts:[{dbPath:path.join(local,'database')}],replSet:{count:1,storageEngine:'wiredTiger'}});
  process.env.MONGODB_URI=db.getUri('greetings');
  fs.writeFileSync(path.join(local,'uri.txt'),process.env.MONGODB_URI);
  try { await require('../src/server').run(()=>db.stop({doCleanup:false})); }
  catch(err){ await db.stop({doCleanup:false});throw err; }
}
main().catch(err=>{console.error('Local startup failed:',err.name==='Error'?err.message:err.name);process.exit(1);});
