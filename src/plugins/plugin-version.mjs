const semver=/^(0|[1-9]\d{0,14})\.(0|[1-9]\d{0,14})\.(0|[1-9]\d{0,14})(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;
const versionParts=version=>typeof version==='string'&&version.length<=100?semver.exec(version):null;
export const isComparableVersion=version=>versionParts(version)!==null;

export function isNewer(candidate,installed){
 const a=versionParts(candidate),b=versionParts(installed);
 if(!a||!b)return false;
 for(let i=1;i<=3;i++)if(a[i]!==b[i])return Number(a[i])>Number(b[i]);
 if(!a[4]||!b[4])return !a[4]&&!!b[4];
 const left=a[4].split('.'),right=b[4].split('.');
 for(let i=0;i<Math.min(left.length,right.length);i++){
  if(left[i]===right[i])continue;
  const ln=/^\d+$/.test(left[i]),rn=/^\d+$/.test(right[i]);
  if(ln&&rn)return BigInt(left[i])>BigInt(right[i]);
  return ln!==rn?rn:left[i]>right[i];
 }
 return left.length>right.length;
}
