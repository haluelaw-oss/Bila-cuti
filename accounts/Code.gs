// Deploy from the Firebase project owner's Apps Script account.
// Link this script to Google Cloud project 404785245762 before authorizing.
const project = 'bila-cuti';
const root = 'https://firestore.googleapis.com/v1/projects/'+project+'/databases/(default)/documents';
const identity = 'https://identitytoolkit.googleapis.com/v1/';
const webKey = 'AIzaSyD4aPy2VyuPAIJ01ZmXe64hbIOBnAvfbiw';

function doPost(event) {
  const reply = status => ContentService.createTextOutput(JSON.stringify({status})).setMimeType(ContentService.MimeType.JSON);
  let locked=false, lock, stage='denied';
  try {
    const {token,uid,operation,pin}=JSON.parse(event.postData.contents);
    if(typeof token!=='string'||typeof uid!=='string'||!/^\w{20,64}$/.test(uid))return reply(stage);
    if(!['delete','reset'].includes(operation))return reply(stage);
    if(operation==='reset'&&(typeof pin!=='string'||!/^\d{6}$/.test(pin)))return reply(stage);
    const lookup=UrlFetchApp.fetch(identity+'accounts:lookup?key='+webKey,{
      method:'post',contentType:'application/json',payload:JSON.stringify({idToken:token}),muteHttpExceptions:true
    });
    if(lookup.getResponseCode()!==200)return reply(stage);
    const current=JSON.parse(lookup.getContentText()).users[0];
    const claims=JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(token.split('.')[1])).getDataAsString());
    if(current.disabled||current.localId===uid||claims.sub!==current.localId||claims.aud!==project||
      claims.iss!=='https://securetoken.google.com/'+project||!(claims.auth_time>Date.now()/1000-180))return reply(stage);
    lock=LockService.getScriptLock();locked=lock.tryLock(5000);
    if(!locked)return reply('busy');
    function api(url,body,method){
      const options={method:method||(body?'post':'get'),headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},muteHttpExceptions:true};
      if(body){options.contentType='application/json';options.payload=JSON.stringify(body)}
      const response=UrlFetchApp.fetch(url,options),result=JSON.parse(response.getContentText()||'{}');
      if(response.getResponseCode()>=300){
        if(url.endsWith('accounts:delete')&&result.error?.message==='USER_NOT_FOUND')return {};
        throw Error('Service request failed')
      }
      return result
    }
    const member=root+'/bcMembers/';
    if(api(member+current.localId).fields.role.stringValue!=='admin')return reply(stage);
    const target=api(member+uid),role=target.fields.role.stringValue;
    const authURL=identity+'projects/'+project+'/accounts:';
    if(operation==='reset'){
      if(role!=='staff')return reply(stage);
      stage='resetFailed';
      api(authURL+'update',{localId:uid,password:pin});
      return reply('ok')
    }
    if(!['staff','pending','removing'].includes(role))return reply(stage);
    stage='deleteFailed';
    function changeRole(doc,value){
      return api(member+uid+'?updateMask.fieldPaths=role&currentDocument.updateTime='+encodeURIComponent(doc.updateTime),
        {fields:{role:{stringValue:value}}},'patch')
    }
    const frozen=role==='removing'?target:changeRole(target,'removing');
    stage='retryDelete';
    const today=Utilities.formatDate(new Date(),'Asia/Kuala_Lumpur','yyyy-MM-dd');
    const rows=api(root+':runQuery',{structuredQuery:{from:[{collectionId:'bcLeave'}],
      where:{fieldFilter:{field:{fieldPath:'uid'},op:'EQUAL',value:{stringValue:uid}}}}});
    const writes=[];
    for(const row of rows){
      if(!row.document)continue;
      const {name,fields,updateTime}=row.document;
      if(fields.end.stringValue<today||fields.status.stringValue==='Rejected')continue;
      if(fields.start.stringValue>=today){
        writes.push({delete:name,currentDocument:{updateTime}},{delete:name.replace('/bcLeave/','/bcTypes/')});
      }else{
        const yesterday=new Date(Date.parse(today+'T00:00:00Z')-86400000).toISOString().slice(0,10);
        writes.push({update:{name,fields:{end:{stringValue:yesterday}}},updateMask:{fieldPaths:['end']},currentDocument:{updateTime}});
      }
    }
    while(writes.length)api(root+':commit',{writes:writes.splice(0,400)});
    api(authURL+'delete',{localId:uid});
    changeRole(frozen,'deleted');
    return reply('ok')
  } catch(e){return reply(stage)}
  finally{if(locked)lock.releaseLock()}
}
