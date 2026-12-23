import http from 'k6/http'
import {check} from 'k6'
export const options = {vus: 5,iterations:100}
export default function(){
 const r=http.post("http://127.0.0.1:8123/jobs",JSON.stringify({name:"k6 text",kind:"text",params:{text:"test sample"}}),{headers:{Authorization:"Bearer "+__ENV.FORGE_KEY,"Content-Type":"application/json"}})
 check(r,{"job accepted":r=>r.status===200})
}
