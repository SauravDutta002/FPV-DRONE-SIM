/* Snippets shared by the world materials. */
export const BUMP = `
vec3 bumpN(vec3 P, vec3 N, float h){
  vec3 dx = dFdx(P), dy = dFdy(P); vec3 r1 = cross(dy,N), r2 = cross(N,dx); float det = dot(dx,r1);
  vec3 g = sign(det)*(dFdx(h)*r1 + dFdy(h)*r2); return normalize(abs(det)*N - g);
}`;

/** Meadow colour as a function of world position. Terrain and grass both call it, so they match. */
export const MEADOW = `
float dryness(vec2 p, sampler2D nz, float mown, float alt){
  float a = texture2D(nz, p*.0021).r, b = texture2D(nz, p*.013).r;
  return smoothstep(.34,.70,a*.65+b*.42+alt*.0014)*(1.-mown*.85);
}
vec3 meadow(vec2 p, sampler2D nz, float mown, float alt){
  float b = texture2D(nz, p.yx*.009).r, c = texture2D(nz, p*.05).g;
  vec3 g = mix(vec3(.088,.125,.034), vec3(.180,.172,.078), dryness(p,nz,mown,alt));
  g = mix(g, vec3(.15,.118,.056), .3*smoothstep(.56,.76,b));
  g = mix(g, vec3(.105,.155,.042)*(.94+.12*step(.5,fract(dot(p,vec2(.21,.06))))), mown*.8);
  return g*(.82+.36*c);
}`;
