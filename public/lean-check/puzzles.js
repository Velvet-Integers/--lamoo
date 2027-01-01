// Allowlisted daily puzzles. The theorem is built only from a puzzle name and bounded whole numbers
// taken from the link. No text from the link is ever placed in the editor, and nothing runs by itself.
(function(g){
 function int(v,max){return typeof v==='string'&&/^\d{1,3}$/.test(v)&&Number(v)<=max?Number(v):null}
 g.leanPuzzle=function(q){
  var p=q.get('puzzle')
  if(p==='sub'){
   var t=q.get('t'),a=int(q.get('a'),999),b=int(q.get('b'),999)
   if((t!=='nat'&&t!=='int')||a===null||b===null||a===b)return null
   return 'theorem dailySub :\n    ('+a+' : '+(t==='int'?'Int':'Nat')+') - '+b+' = '+(t==='int'?a-b:Math.max(0,a-b))+' := by\n  decide'
  }
  if(p==='div'){
   var n=int(q.get('n'),999),d=int(q.get('d'),99),c=int(q.get('claim'),999)
   if(n===null||d===null||c===null)return null
   return 'theorem dailyDiv :\n    ('+n+' : Nat) / '+d+' = '+c+' := by\n  decide'
  }
  return null
 }
})(globalThis)
