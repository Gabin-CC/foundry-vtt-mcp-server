// Raw export observation only, not a Foundry DataModel conversion. Arrays,
// ID-keyed dictionaries and contiguous numeric indexes occur in saved exports.
// Keep the original values and identity; never invent missing IDs or reorder
// an ID dictionary into a supposed native sequence.
const ID=/^[A-Za-z0-9]{16}$/;
const plain=v=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&
  (Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
export function rawAdvancementShape(raw){
  if(raw==null)return {shape:"absent",count:null,entries:null};
  if(Array.isArray(raw))return {shape:"array",count:raw.length,entries:raw};
  if(!plain(raw))return {shape:"malformed",count:null,entries:null};
  const rows=Object.entries(raw);
  if(!rows.length)return {shape:"empty_object",count:0,entries:[]};
  const numeric=rows.every(([key],i)=>key===String(i));
  const keyed=rows.every(([key])=>ID.test(key));
  if(!numeric&&!keyed)return {shape:"malformed_index",count:rows.length,entries:null};
  // Every ID key must agree with the document ID. A numeric index is only an
  // index; each embedded value still needs its own real _id in the auditor.
  if(keyed&&rows.some(([key,v])=>!plain(v)||v._id!==key))
    return {shape:"id_index_identity_mismatch",count:rows.length,entries:null};
  return {shape:numeric?"numeric_index":"id_index",count:rows.length,entries:rows.map(([,v])=>v)};
}
