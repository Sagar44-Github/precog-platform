import{C as z,p as B,ds as q,H as Q,dt as $,S as U,V as T,A as j,e as O,c as I,aI as ys,aw as xs,aD as ws,N as st,bD as de,cr as is,aM as Ut,aN as Lt,bt as bs,bu as Ms,aL as _s,j as zt,at as Ss,ar as os,b1 as Ft,cY as as,du as ns,dv as Ts,dw as Ds,a2 as ks,aT as Cs,af as Es,ag as Ps,ah as As,ai as rs,aj as zs,ak as Rs,dx as Us,dy as Fe,a3 as ls,D as xe,dj as Ls,i as cs,J as Fs,U as kt,aJ as Is,dz as Ns,b as S,P as Be,dA as Os,aW as Bs,h as It,dB as Nt,Q as qe,m as Gs,q as Vs,k as Ot,B as it,M as H,g as hs,I as Je,s as js,r as we,t as F,aS as Hs,d8 as us,dr as Ws,a as $s,y as Ct,d as et,T as fe,f as Le,G as K,dC as qs,O as Et,dn as Pt,dp as Qs,x as At,dD as Zs,dE as Ks,ad as Xs,a9 as Bt,ab as Ys,cw as Js,dF as Gt,co as ei,z as ti,R as si,cC as Vt,u as ii,dG as oi,dH as ai}from"./three.module-BNbGKaOm.js";import{P as Ge,C as X,F as Ve,E as ni,R as ri,S as Mt,O as li}from"./RenderPass-Dsu9JfaV.js";const ci={uniforms:{tDiffuse:{value:null},luminosityThreshold:{value:1},smoothWidth:{value:1},defaultColor:{value:new z(0)},defaultOpacity:{value:0}},vertexShader:`

		varying vec2 vUv;

		void main() {

			vUv = uv;

			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,fragmentShader:`

		uniform sampler2D tDiffuse;
		uniform vec3 defaultColor;
		uniform float defaultOpacity;
		uniform float luminosityThreshold;
		uniform float smoothWidth;

		varying vec2 vUv;

		void main() {

			vec4 texel = texture2D( tDiffuse, vUv );

			float v = luminance( texel.xyz );

			vec4 outputColor = vec4( defaultColor.rgb, defaultOpacity );

			float alpha = smoothstep( luminosityThreshold, luminosityThreshold + smoothWidth, v );

			gl_FragColor = mix( outputColor, texel, alpha );

		}`};class be extends Ge{constructor(e,t=1,s,i){super(),this.strength=t,this.radius=s,this.threshold=i,this.resolution=e!==void 0?new B(e.x,e.y):new B(256,256),this.clearColor=new z(0,0,0),this.needsSwap=!1,this.renderTargetsHorizontal=[],this.renderTargetsVertical=[],this.nMips=5;let o=Math.round(this.resolution.x/2),a=Math.round(this.resolution.y/2);this.renderTargetBright=new q(o,a,{type:Q,depthBuffer:!1}),this.renderTargetBright.texture.name="UnrealBloomPass.bright",this.renderTargetBright.texture.generateMipmaps=!1;for(let c=0;c<this.nMips;c++){const d=new q(o,a,{type:Q,depthBuffer:!1});d.texture.name="UnrealBloomPass.h"+c,d.texture.generateMipmaps=!1,this.renderTargetsHorizontal.push(d);const f=new q(o,a,{type:Q,depthBuffer:!1});f.texture.name="UnrealBloomPass.v"+c,f.texture.generateMipmaps=!1,this.renderTargetsVertical.push(f),o=Math.round(o/2),a=Math.round(a/2)}const n=ci;this.highPassUniforms=$.clone(n.uniforms),this.highPassUniforms.luminosityThreshold.value=i,this.highPassUniforms.smoothWidth.value=.01,this.materialHighPassFilter=new U({uniforms:this.highPassUniforms,vertexShader:n.vertexShader,fragmentShader:n.fragmentShader}),this.separableBlurMaterials=[];const r=[6,10,14,18,22];o=Math.round(this.resolution.x/2),a=Math.round(this.resolution.y/2);for(let c=0;c<this.nMips;c++)this.separableBlurMaterials.push(this._getSeparableBlurMaterial(r[c])),this.separableBlurMaterials[c].uniforms.invSize.value=new B(1/o,1/a),o=Math.round(o/2),a=Math.round(a/2);this.compositeMaterial=this._getCompositeMaterial(this.nMips),this.compositeMaterial.uniforms.blurTexture1.value=this.renderTargetsVertical[0].texture,this.compositeMaterial.uniforms.blurTexture2.value=this.renderTargetsVertical[1].texture,this.compositeMaterial.uniforms.blurTexture3.value=this.renderTargetsVertical[2].texture,this.compositeMaterial.uniforms.blurTexture4.value=this.renderTargetsVertical[3].texture,this.compositeMaterial.uniforms.blurTexture5.value=this.renderTargetsVertical[4].texture,this.compositeMaterial.uniforms.bloomStrength.value=t,this.compositeMaterial.uniforms.bloomRadius.value=.1;const h=[1,.8,.6,.4,.2];this.compositeMaterial.uniforms.bloomFactors.value=h,this.bloomTintColors=[new T(1,1,1),new T(1,1,1),new T(1,1,1),new T(1,1,1),new T(1,1,1)],this.compositeMaterial.uniforms.bloomTintColors.value=this.bloomTintColors,this.copyUniforms=$.clone(X.uniforms),this.blendMaterial=new U({uniforms:this.copyUniforms,vertexShader:X.vertexShader,fragmentShader:X.fragmentShader,premultipliedAlpha:!0,blending:j,depthTest:!1,depthWrite:!1,transparent:!0}),this._oldClearColor=new z,this._oldClearAlpha=1,this._basic=new O,this._fsQuad=new Ve(null)}dispose(){for(let e=0;e<this.renderTargetsHorizontal.length;e++)this.renderTargetsHorizontal[e].dispose();for(let e=0;e<this.renderTargetsVertical.length;e++)this.renderTargetsVertical[e].dispose();this.renderTargetBright.dispose();for(let e=0;e<this.separableBlurMaterials.length;e++)this.separableBlurMaterials[e].dispose();this.compositeMaterial.dispose(),this.blendMaterial.dispose(),this._basic.dispose(),this._fsQuad.dispose()}setSize(e,t){let s=Math.round(e/2),i=Math.round(t/2);this.renderTargetBright.setSize(s,i);for(let o=0;o<this.nMips;o++)this.renderTargetsHorizontal[o].setSize(s,i),this.renderTargetsVertical[o].setSize(s,i),this.separableBlurMaterials[o].uniforms.invSize.value=new B(1/s,1/i),s=Math.round(s/2),i=Math.round(i/2)}render(e,t,s,i,o){e.getClearColor(this._oldClearColor),this._oldClearAlpha=e.getClearAlpha();const a=e.autoClear;e.autoClear=!1,e.setClearColor(this.clearColor,0),o&&e.state.buffers.stencil.setTest(!1),this.renderToScreen&&(this._fsQuad.material=this._basic,this._basic.map=s.texture,e.setRenderTarget(null),e.clear(),this._fsQuad.render(e)),this.highPassUniforms.tDiffuse.value=s.texture,this.highPassUniforms.luminosityThreshold.value=this.threshold,this._fsQuad.material=this.materialHighPassFilter,e.setRenderTarget(this.renderTargetBright),e.clear(),this._fsQuad.render(e);let n=this.renderTargetBright;for(let r=0;r<this.nMips;r++)this._fsQuad.material=this.separableBlurMaterials[r],this.separableBlurMaterials[r].uniforms.colorTexture.value=n.texture,this.separableBlurMaterials[r].uniforms.direction.value=be.BlurDirectionX,e.setRenderTarget(this.renderTargetsHorizontal[r]),e.clear(),this._fsQuad.render(e),this.separableBlurMaterials[r].uniforms.colorTexture.value=this.renderTargetsHorizontal[r].texture,this.separableBlurMaterials[r].uniforms.direction.value=be.BlurDirectionY,e.setRenderTarget(this.renderTargetsVertical[r]),e.clear(),this._fsQuad.render(e),n=this.renderTargetsVertical[r];this._fsQuad.material=this.compositeMaterial,this.compositeMaterial.uniforms.bloomStrength.value=this.strength,this.compositeMaterial.uniforms.bloomRadius.value=this.radius,this.compositeMaterial.uniforms.bloomTintColors.value=this.bloomTintColors,e.setRenderTarget(this.renderTargetsHorizontal[0]),e.clear(),this._fsQuad.render(e),this._fsQuad.material=this.blendMaterial,this.copyUniforms.tDiffuse.value=this.renderTargetsHorizontal[0].texture,o&&e.state.buffers.stencil.setTest(!0),this.renderToScreen?(e.setRenderTarget(null),this._fsQuad.render(e)):(e.setRenderTarget(s),this._fsQuad.render(e)),e.setClearColor(this._oldClearColor,this._oldClearAlpha),e.autoClear=a}_getSeparableBlurMaterial(e){const t=[],s=e/3;for(let a=0;a<e;a++)t.push(.39894*Math.exp(-.5*a*a/(s*s))/s);const i=[],o=[];for(let a=1;a<e;a+=2){const n=t[a],r=a+1<e?t[a+1]:0,h=n+r;i.push((a*n+(a+1)*r)/h),o.push(h)}return new U({defines:{KERNEL_PAIRS:i.length},uniforms:{colorTexture:{value:null},invSize:{value:new B(.5,.5)},direction:{value:new B(.5,.5)},centerWeight:{value:t[0]},gaussianOffsets:{value:i},gaussianWeights:{value:o}},vertexShader:`

				varying vec2 vUv;

				void main() {

					vUv = uv;
					gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

				}`,fragmentShader:`

				#include <common>

				varying vec2 vUv;

				uniform sampler2D colorTexture;
				uniform vec2 invSize;
				uniform vec2 direction;
				uniform float centerWeight;
				uniform float gaussianOffsets[KERNEL_PAIRS];
				uniform float gaussianWeights[KERNEL_PAIRS];

				void main() {

					vec3 diffuseSum = texture2D( colorTexture, vUv ).rgb * centerWeight;

					for ( int i = 0; i < KERNEL_PAIRS; i ++ ) {

						vec2 uvOffset = direction * invSize * gaussianOffsets[ i ];
						vec3 sample1 = texture2D( colorTexture, vUv + uvOffset ).rgb;
						vec3 sample2 = texture2D( colorTexture, vUv - uvOffset ).rgb;
						diffuseSum += ( sample1 + sample2 ) * gaussianWeights[ i ];

					}

					gl_FragColor = vec4( diffuseSum, 1.0 );

				}`})}_getCompositeMaterial(e){return new U({defines:{NUM_MIPS:e},uniforms:{blurTexture1:{value:null},blurTexture2:{value:null},blurTexture3:{value:null},blurTexture4:{value:null},blurTexture5:{value:null},bloomStrength:{value:1},bloomFactors:{value:null},bloomTintColors:{value:null},bloomRadius:{value:0}},vertexShader:`

				varying vec2 vUv;

				void main() {

					vUv = uv;
					gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

				}`,fragmentShader:`

				varying vec2 vUv;

				uniform sampler2D blurTexture1;
				uniform sampler2D blurTexture2;
				uniform sampler2D blurTexture3;
				uniform sampler2D blurTexture4;
				uniform sampler2D blurTexture5;
				uniform float bloomStrength;
				uniform float bloomRadius;
				uniform float bloomFactors[NUM_MIPS];
				uniform vec3 bloomTintColors[NUM_MIPS];

				float lerpBloomFactor( const in float factor ) {

					float mirrorFactor = 1.2 - factor;
					return mix( factor, mirrorFactor, bloomRadius );

				}

				void main() {

					// 3.0 for backwards compatibility with previous alpha-based intensity
					vec3 bloom = 3.0 * bloomStrength * (
						lerpBloomFactor( bloomFactors[ 0 ] ) * bloomTintColors[ 0 ] * texture2D( blurTexture1, vUv ).rgb +
						lerpBloomFactor( bloomFactors[ 1 ] ) * bloomTintColors[ 1 ] * texture2D( blurTexture2, vUv ).rgb +
						lerpBloomFactor( bloomFactors[ 2 ] ) * bloomTintColors[ 2 ] * texture2D( blurTexture3, vUv ).rgb +
						lerpBloomFactor( bloomFactors[ 3 ] ) * bloomTintColors[ 3 ] * texture2D( blurTexture4, vUv ).rgb +
						lerpBloomFactor( bloomFactors[ 4 ] ) * bloomTintColors[ 4 ] * texture2D( blurTexture5, vUv ).rgb
					);

					float bloomAlpha = max( bloom.r, max( bloom.g, bloom.b ) );
					gl_FragColor = vec4( bloom, bloomAlpha );

				}`})}}be.BlurDirectionX=new B(1,0);be.BlurDirectionY=new B(0,1);class hi{constructor(e=Math){this.grad3=[[1,1,0],[-1,1,0],[1,-1,0],[-1,-1,0],[1,0,1],[-1,0,1],[1,0,-1],[-1,0,-1],[0,1,1],[0,-1,1],[0,1,-1],[0,-1,-1]],this.grad4=[[0,1,1,1],[0,1,1,-1],[0,1,-1,1],[0,1,-1,-1],[0,-1,1,1],[0,-1,1,-1],[0,-1,-1,1],[0,-1,-1,-1],[1,0,1,1],[1,0,1,-1],[1,0,-1,1],[1,0,-1,-1],[-1,0,1,1],[-1,0,1,-1],[-1,0,-1,1],[-1,0,-1,-1],[1,1,0,1],[1,1,0,-1],[1,-1,0,1],[1,-1,0,-1],[-1,1,0,1],[-1,1,0,-1],[-1,-1,0,1],[-1,-1,0,-1],[1,1,1,0],[1,1,-1,0],[1,-1,1,0],[1,-1,-1,0],[-1,1,1,0],[-1,1,-1,0],[-1,-1,1,0],[-1,-1,-1,0]],this.p=[];for(let t=0;t<256;t++)this.p[t]=Math.floor(e.random()*256);this.perm=[];for(let t=0;t<512;t++)this.perm[t]=this.p[t&255];this.simplex=[[0,1,2,3],[0,1,3,2],[0,0,0,0],[0,2,3,1],[0,0,0,0],[0,0,0,0],[0,0,0,0],[1,2,3,0],[0,2,1,3],[0,0,0,0],[0,3,1,2],[0,3,2,1],[0,0,0,0],[0,0,0,0],[0,0,0,0],[1,3,2,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[1,2,0,3],[0,0,0,0],[1,3,0,2],[0,0,0,0],[0,0,0,0],[0,0,0,0],[2,3,0,1],[2,3,1,0],[1,0,2,3],[1,0,3,2],[0,0,0,0],[0,0,0,0],[0,0,0,0],[2,0,3,1],[0,0,0,0],[2,1,3,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[2,0,1,3],[0,0,0,0],[0,0,0,0],[0,0,0,0],[3,0,1,2],[3,0,2,1],[0,0,0,0],[3,1,2,0],[2,1,0,3],[0,0,0,0],[0,0,0,0],[0,0,0,0],[3,1,0,2],[0,0,0,0],[3,2,0,1],[3,2,1,0]]}noise(e,t){let s,i,o;const a=.5*(Math.sqrt(3)-1),n=(e+t)*a,r=Math.floor(e+n),h=Math.floor(t+n),c=(3-Math.sqrt(3))/6,d=(r+h)*c,f=r-d,p=h-d,u=e-f,m=t-p;let v,g;u>m?(v=1,g=0):(v=0,g=1);const y=u-v+c,w=m-g+c,b=u-1+2*c,M=m-1+2*c,E=r&255,k=h&255,P=this.perm[E+this.perm[k]]%12,C=this.perm[E+v+this.perm[k+g]]%12,_=this.perm[E+1+this.perm[k+1]]%12;let A=.5-u*u-m*m;A<0?s=0:(A*=A,s=A*A*this._dot(this.grad3[P],u,m));let D=.5-y*y-w*w;D<0?i=0:(D*=D,i=D*D*this._dot(this.grad3[C],y,w));let G=.5-b*b-M*M;return G<0?o=0:(G*=G,o=G*G*this._dot(this.grad3[_],b,M)),70*(s+i+o)}noise3d(e,t,s){let i,o,a,n;const h=(e+t+s)*.3333333333333333,c=Math.floor(e+h),d=Math.floor(t+h),f=Math.floor(s+h),p=1/6,u=(c+d+f)*p,m=c-u,v=d-u,g=f-u,y=e-m,w=t-v,b=s-g;let M,E,k,P,C,_;y>=w?w>=b?(M=1,E=0,k=0,P=1,C=1,_=0):y>=b?(M=1,E=0,k=0,P=1,C=0,_=1):(M=0,E=0,k=1,P=1,C=0,_=1):w<b?(M=0,E=0,k=1,P=0,C=1,_=1):y<b?(M=0,E=1,k=0,P=0,C=1,_=1):(M=0,E=1,k=0,P=1,C=1,_=0);const A=y-M+p,D=w-E+p,G=b-k+p,ne=y-P+2*p,re=w-C+2*p,J=b-_+2*p,Me=y-1+3*p,_e=w-1+3*p,L=b-1+3*p,le=c&255,ce=d&255,he=f&255,je=this.perm[le+this.perm[ce+this.perm[he]]]%12,He=this.perm[le+M+this.perm[ce+E+this.perm[he+k]]]%12,We=this.perm[le+P+this.perm[ce+C+this.perm[he+_]]]%12,$e=this.perm[le+1+this.perm[ce+1+this.perm[he+1]]]%12;let ee=.6-y*y-w*w-b*b;ee<0?i=0:(ee*=ee,i=ee*ee*this._dot3(this.grad3[je],y,w,b));let te=.6-A*A-D*D-G*G;te<0?o=0:(te*=te,o=te*te*this._dot3(this.grad3[He],A,D,G));let se=.6-ne*ne-re*re-J*J;se<0?a=0:(se*=se,a=se*se*this._dot3(this.grad3[We],ne,re,J));let ie=.6-Me*Me-_e*_e-L*L;return ie<0?n=0:(ie*=ie,n=ie*ie*this._dot3(this.grad3[$e],Me,_e,L)),32*(i+o+a+n)}noise4d(e,t,s,i){const o=this.grad4,a=this.simplex,n=this.perm,r=(Math.sqrt(5)-1)/4,h=(5-Math.sqrt(5))/20;let c,d,f,p,u;const m=(e+t+s+i)*r,v=Math.floor(e+m),g=Math.floor(t+m),y=Math.floor(s+m),w=Math.floor(i+m),b=(v+g+y+w)*h,M=v-b,E=g-b,k=y-b,P=w-b,C=e-M,_=t-E,A=s-k,D=i-P,G=C>_?32:0,ne=C>A?16:0,re=_>A?8:0,J=C>D?4:0,Me=_>D?2:0,_e=A>D?1:0,L=G+ne+re+J+Me+_e,le=a[L][0]>=3?1:0,ce=a[L][1]>=3?1:0,he=a[L][2]>=3?1:0,je=a[L][3]>=3?1:0,He=a[L][0]>=2?1:0,We=a[L][1]>=2?1:0,$e=a[L][2]>=2?1:0,ee=a[L][3]>=2?1:0,te=a[L][0]>=1?1:0,se=a[L][1]>=1?1:0,ie=a[L][2]>=1?1:0,Rt=a[L][3]>=1?1:0,nt=C-le+h,rt=_-ce+h,lt=A-he+h,ct=D-je+h,ht=C-He+2*h,ut=_-We+2*h,dt=A-$e+2*h,ft=D-ee+2*h,mt=C-te+3*h,pt=_-se+3*h,vt=A-ie+3*h,gt=D-Rt+3*h,yt=C-1+4*h,xt=_-1+4*h,wt=A-1+4*h,bt=D-1+4*h,Se=v&255,Te=g&255,De=y&255,ke=w&255,fs=n[Se+n[Te+n[De+n[ke]]]]%32,ms=n[Se+le+n[Te+ce+n[De+he+n[ke+je]]]]%32,ps=n[Se+He+n[Te+We+n[De+$e+n[ke+ee]]]]%32,vs=n[Se+te+n[Te+se+n[De+ie+n[ke+Rt]]]]%32,gs=n[Se+1+n[Te+1+n[De+1+n[ke+1]]]]%32;let Ce=.6-C*C-_*_-A*A-D*D;Ce<0?c=0:(Ce*=Ce,c=Ce*Ce*this._dot4(o[fs],C,_,A,D));let Ee=.6-nt*nt-rt*rt-lt*lt-ct*ct;Ee<0?d=0:(Ee*=Ee,d=Ee*Ee*this._dot4(o[ms],nt,rt,lt,ct));let Pe=.6-ht*ht-ut*ut-dt*dt-ft*ft;Pe<0?f=0:(Pe*=Pe,f=Pe*Pe*this._dot4(o[ps],ht,ut,dt,ft));let Ae=.6-mt*mt-pt*pt-vt*vt-gt*gt;Ae<0?p=0:(Ae*=Ae,p=Ae*Ae*this._dot4(o[vs],mt,pt,vt,gt));let ze=.6-yt*yt-xt*xt-wt*wt-bt*bt;return ze<0?u=0:(ze*=ze,u=ze*ze*this._dot4(o[gs],yt,xt,wt,bt)),27*(c+d+f+p+u)}_dot(e,t,s){return e[0]*t+e[1]*s}_dot3(e,t,s,i){return e[0]*t+e[1]*s+e[2]*i}_dot4(e,t,s,i,o){return e[0]*t+e[1]*s+e[2]*i+e[3]*o}}const Qe={defines:{PERSPECTIVE_CAMERA:1,KERNEL_SIZE:32},uniforms:{tNormal:{value:null},tDepth:{value:null},tNoise:{value:null},kernel:{value:null},cameraNear:{value:null},cameraFar:{value:null},resolution:{value:new B},cameraProjectionMatrix:{value:new I},cameraInverseProjectionMatrix:{value:new I},kernelRadius:{value:8},minDistance:{value:.005},maxDistance:{value:.05}},vertexShader:`

		varying vec2 vUv;

		void main() {

			vUv = uv;

			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,fragmentShader:`
		uniform highp sampler2D tNormal;
		uniform highp sampler2D tDepth;
		uniform sampler2D tNoise;

		uniform vec3 kernel[ KERNEL_SIZE ];

		uniform vec2 resolution;

		uniform float cameraNear;
		uniform float cameraFar;
		uniform mat4 cameraProjectionMatrix;
		uniform mat4 cameraInverseProjectionMatrix;

		uniform float kernelRadius;
		uniform float minDistance; // avoid artifacts caused by neighbour fragments with minimal depth difference
		uniform float maxDistance; // avoid the influence of fragments which are too far away

		varying vec2 vUv;

		#include <packing>

		#ifdef USE_REVERSED_DEPTH_BUFFER

			const float depthThreshold = 0.0;

		#else

			const float depthThreshold = 1.0;

		#endif

		float getDepth( const in vec2 screenPosition ) {

			return texture2D( tDepth, screenPosition ).x;

		}

		float getLinearDepth( const in vec2 screenPosition ) {

			#if PERSPECTIVE_CAMERA == 1

				float fragCoordZ = texture2D( tDepth, screenPosition ).x;
				float viewZ = perspectiveDepthToViewZ( fragCoordZ, cameraNear, cameraFar );
				return viewZToOrthographicDepth( viewZ, cameraNear, cameraFar );

			#else

				return texture2D( tDepth, screenPosition ).x;

			#endif

		}

		float getViewZ( const in float depth ) {

			#if PERSPECTIVE_CAMERA == 1

				return perspectiveDepthToViewZ( depth, cameraNear, cameraFar );

			#else

				return orthographicDepthToViewZ( depth, cameraNear, cameraFar );

			#endif

		}

		vec3 getViewPosition( const in vec2 screenPosition, const in float depth, const in float viewZ ) {

			float clipW = cameraProjectionMatrix[2][3] * viewZ + cameraProjectionMatrix[3][3];

			vec4 clipPosition = vec4( ( vec3( screenPosition, depth ) - 0.5 ) * 2.0, 1.0 );

			clipPosition *= clipW; // unprojection.

			return ( cameraInverseProjectionMatrix * clipPosition ).xyz;

		}

		vec3 getViewNormal( const in vec2 screenPosition ) {

			return unpackRGBToNormal( texture2D( tNormal, screenPosition ).xyz );

		}

		void main() {

			float depth = getDepth( vUv );

			if ( depth == depthThreshold ) {

				gl_FragColor = vec4( 1.0 ); // don't influence background

			} else {

				float viewZ = getViewZ( depth );

				vec3 viewPosition = getViewPosition( vUv, depth, viewZ );
				vec3 viewNormal = getViewNormal( vUv );

				vec2 noiseScale = vec2( resolution.x / 4.0, resolution.y / 4.0 );
				vec3 random = vec3( texture2D( tNoise, vUv * noiseScale ).r );

				// compute matrix used to reorient a kernel vector

				vec3 tangent = normalize( random - viewNormal * dot( random, viewNormal ) );
				vec3 bitangent = cross( viewNormal, tangent );
				mat3 kernelMatrix = mat3( tangent, bitangent, viewNormal );

				float occlusion = 0.0;

				for ( int i = 0; i < KERNEL_SIZE; i ++ ) {

					vec3 sampleVector = kernelMatrix * kernel[ i ]; // reorient sample vector in view space
					vec3 samplePoint = viewPosition + ( sampleVector * kernelRadius ); // calculate sample point

					vec4 samplePointNDC = cameraProjectionMatrix * vec4( samplePoint, 1.0 ); // project point and calculate NDC
					samplePointNDC /= samplePointNDC.w;

					vec2 samplePointUv = samplePointNDC.xy * 0.5 + 0.5; // compute uv coordinates

					float realDepth = getLinearDepth( samplePointUv ); // get linear depth from depth texture
					float sampleDepth = viewZToOrthographicDepth( samplePoint.z, cameraNear, cameraFar ); // compute linear depth of the sample view Z value
					float delta = sampleDepth - realDepth;

					if ( delta > minDistance && delta < maxDistance ) { // if fragment is before sample point, increase occlusion

						occlusion += 1.0;

					}

				}

				occlusion = clamp( occlusion / float( KERNEL_SIZE ), 0.0, 1.0 );

				gl_FragColor = vec4( vec3( 1.0 - occlusion ), 1.0 );

			}

		}`},Ze={defines:{PERSPECTIVE_CAMERA:1},uniforms:{tDepth:{value:null},cameraNear:{value:null},cameraFar:{value:null}},vertexShader:`varying vec2 vUv;

		void main() {

			vUv = uv;
			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,fragmentShader:`uniform sampler2D tDepth;

		uniform float cameraNear;
		uniform float cameraFar;

		varying vec2 vUv;

		#include <packing>

		float getLinearDepth( const in vec2 screenPosition ) {

			#if PERSPECTIVE_CAMERA == 1

				float fragCoordZ = texture2D( tDepth, screenPosition ).x;
				float viewZ = perspectiveDepthToViewZ( fragCoordZ, cameraNear, cameraFar );
				return viewZToOrthographicDepth( viewZ, cameraNear, cameraFar );

			#else

				return texture2D( tDepth, screenPosition ).x;

			#endif

		}

		void main() {

			float depth = getLinearDepth( vUv );
			gl_FragColor = vec4( vec3( 1.0 - depth ), 1.0 );

		}`},Ke={uniforms:{tDiffuse:{value:null},resolution:{value:new B}},vertexShader:`varying vec2 vUv;

		void main() {

			vUv = uv;
			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,fragmentShader:`uniform sampler2D tDiffuse;

		uniform vec2 resolution;

		varying vec2 vUv;

		void main() {

			vec2 texelSize = ( 1.0 / resolution );
			float result = 0.0;

			for ( int i = - 2; i <= 2; i ++ ) {

				for ( int j = - 2; j <= 2; j ++ ) {

					vec2 offset = ( vec2( float( i ), float( j ) ) ) * texelSize;
					result += texture2D( tDiffuse, vUv + offset ).r;

				}

			}

			gl_FragColor = vec4( vec3( result / ( 5.0 * 5.0 ) ), 1.0 );

		}`};class ae extends Ge{constructor(e,t,s=512,i=512,o=32){super(),this.width=s,this.height=i,this.clear=!0,this.needsSwap=!1,this.camera=t,this.scene=e,this.kernelRadius=8,this.kernel=[],this.noiseTexture=null,this.output=0,this.minDistance=.005,this.maxDistance=.1,this._visibilityCache=[],this._generateSampleKernel(o),this._generateRandomKernelRotations();const a=new ys;a.format=xs,a.type=ws,this.normalRenderTarget=new q(this.width,this.height,{minFilter:st,magFilter:st,type:Q,depthTexture:a}),this.ssaoRenderTarget=new q(this.width,this.height,{type:Q,depthBuffer:!1}),this.blurRenderTarget=this.ssaoRenderTarget.clone(),this.ssaoMaterial=new U({defines:Object.assign({},Qe.defines),uniforms:$.clone(Qe.uniforms),vertexShader:Qe.vertexShader,fragmentShader:Qe.fragmentShader,blending:de}),this.ssaoMaterial.defines.KERNEL_SIZE=o,this.ssaoMaterial.uniforms.tNormal.value=this.normalRenderTarget.texture,this.ssaoMaterial.uniforms.tDepth.value=this.normalRenderTarget.depthTexture,this.ssaoMaterial.uniforms.tNoise.value=this.noiseTexture,this.ssaoMaterial.uniforms.kernel.value=this.kernel,this.ssaoMaterial.uniforms.cameraNear.value=this.camera.near,this.ssaoMaterial.uniforms.cameraFar.value=this.camera.far,this.ssaoMaterial.uniforms.resolution.value.set(this.width,this.height),this.ssaoMaterial.uniforms.cameraProjectionMatrix.value.copy(this.camera.projectionMatrix),this.ssaoMaterial.uniforms.cameraInverseProjectionMatrix.value.copy(this.camera.projectionMatrixInverse),this.normalMaterial=new is,this.normalMaterial.blending=de,this.blurMaterial=new U({defines:Object.assign({},Ke.defines),uniforms:$.clone(Ke.uniforms),vertexShader:Ke.vertexShader,fragmentShader:Ke.fragmentShader}),this.blurMaterial.uniforms.tDiffuse.value=this.ssaoRenderTarget.texture,this.blurMaterial.uniforms.resolution.value.set(this.width,this.height),this.depthRenderMaterial=new U({defines:Object.assign({},Ze.defines),uniforms:$.clone(Ze.uniforms),vertexShader:Ze.vertexShader,fragmentShader:Ze.fragmentShader,blending:de}),this.depthRenderMaterial.uniforms.tDepth.value=this.normalRenderTarget.depthTexture,this.depthRenderMaterial.uniforms.cameraNear.value=this.camera.near,this.depthRenderMaterial.uniforms.cameraFar.value=this.camera.far,this.copyMaterial=new U({uniforms:$.clone(X.uniforms),vertexShader:X.vertexShader,fragmentShader:X.fragmentShader,transparent:!0,depthTest:!1,depthWrite:!1,blendSrc:Ms,blendDst:Lt,blendEquation:Ut,blendSrcAlpha:bs,blendDstAlpha:Lt,blendEquationAlpha:Ut}),this._fsQuad=new Ve(null),this._originalClearColor=new z}dispose(){this.normalRenderTarget.dispose(),this.ssaoRenderTarget.dispose(),this.blurRenderTarget.dispose(),this.normalMaterial.dispose(),this.blurMaterial.dispose(),this.copyMaterial.dispose(),this.depthRenderMaterial.dispose(),this._fsQuad.dispose()}render(e,t,s){switch(this._overrideVisibility(),this._renderOverride(e,this.normalMaterial,this.normalRenderTarget,7829503,1),this._restoreVisibility(),this.ssaoMaterial.uniforms.kernelRadius.value=this.kernelRadius,this.ssaoMaterial.uniforms.minDistance.value=this.minDistance,this.ssaoMaterial.uniforms.maxDistance.value=this.maxDistance,this._renderPass(e,this.ssaoMaterial,this.ssaoRenderTarget),this._renderPass(e,this.blurMaterial,this.blurRenderTarget),this.output){case ae.OUTPUT.SSAO:this.copyMaterial.uniforms.tDiffuse.value=this.ssaoRenderTarget.texture,this.copyMaterial.blending=de,this._renderPass(e,this.copyMaterial,this.renderToScreen?null:s);break;case ae.OUTPUT.Blur:this.copyMaterial.uniforms.tDiffuse.value=this.blurRenderTarget.texture,this.copyMaterial.blending=de,this._renderPass(e,this.copyMaterial,this.renderToScreen?null:s);break;case ae.OUTPUT.Depth:this._renderPass(e,this.depthRenderMaterial,this.renderToScreen?null:s);break;case ae.OUTPUT.Normal:this.copyMaterial.uniforms.tDiffuse.value=this.normalRenderTarget.texture,this.copyMaterial.blending=de,this._renderPass(e,this.copyMaterial,this.renderToScreen?null:s);break;case ae.OUTPUT.Default:this.copyMaterial.uniforms.tDiffuse.value=this.blurRenderTarget.texture,this.copyMaterial.blending=_s,this._renderPass(e,this.copyMaterial,this.renderToScreen?null:s);break;default:console.warn("THREE.SSAOPass: Unknown output type.")}}setSize(e,t){this.width=e,this.height=t,this.ssaoRenderTarget.setSize(e,t),this.normalRenderTarget.setSize(e,t),this.blurRenderTarget.setSize(e,t),this.ssaoMaterial.uniforms.resolution.value.set(e,t),this.ssaoMaterial.uniforms.cameraProjectionMatrix.value.copy(this.camera.projectionMatrix),this.ssaoMaterial.uniforms.cameraInverseProjectionMatrix.value.copy(this.camera.projectionMatrixInverse),this.blurMaterial.uniforms.resolution.value.set(e,t)}_renderPass(e,t,s,i,o){e.getClearColor(this._originalClearColor);const a=e.getClearAlpha(),n=e.autoClear;e.setRenderTarget(s),e.autoClear=!1,i!=null&&(e.setClearColor(i),e.setClearAlpha(o||0),e.clear()),this._fsQuad.material=t,this._fsQuad.render(e),e.autoClear=n,e.setClearColor(this._originalClearColor),e.setClearAlpha(a)}_renderOverride(e,t,s,i,o){e.getClearColor(this._originalClearColor);const a=e.getClearAlpha(),n=e.autoClear;e.setRenderTarget(s),e.autoClear=!1,i=t.clearColor||i,o=t.clearAlpha||o,i!=null&&(e.setClearColor(i),e.setClearAlpha(o||0),e.clear()),this.scene.overrideMaterial=t,e.render(this.scene,this.camera),this.scene.overrideMaterial=null,e.autoClear=n,e.setClearColor(this._originalClearColor),e.setClearAlpha(a)}_generateSampleKernel(e){const t=this.kernel;for(let s=0;s<e;s++){const i=new T;i.x=Math.random()*2-1,i.y=Math.random()*2-1,i.z=Math.random(),i.normalize();let o=s/e;o=as.lerp(.1,1,o*o),i.multiplyScalar(o),t.push(i)}}_generateRandomKernelRotations(){const s=new hi,i=4*4,o=new Float32Array(i);for(let a=0;a<i;a++){const n=Math.random()*2-1,r=Math.random()*2-1,h=0;o[a]=s.noise3d(n,r,h)}this.noiseTexture=new zt(o,4,4,Ss,os),this.noiseTexture.wrapS=Ft,this.noiseTexture.wrapT=Ft,this.noiseTexture.needsUpdate=!0}_overrideVisibility(){const e=this.scene,t=this._visibilityCache;e.traverse(function(s){(s.isPoints||s.isLine||s.isLine2)&&s.visible&&(s.visible=!1,t.push(s))})}_restoreVisibility(){const e=this._visibilityCache;for(let t=0;t<e.length;t++)e[t].visible=!0;e.length=0}}ae.OUTPUT={Default:0,SSAO:1,Blur:2,Depth:3,Normal:4};const Xe={defines:{DEPTH_PACKING:1,PERSPECTIVE_CAMERA:1},uniforms:{tColor:{value:null},tDepth:{value:null},focus:{value:1},aspect:{value:1},aperture:{value:.025},maxblur:{value:.01},nearClip:{value:1},farClip:{value:1e3}},vertexShader:`

		varying vec2 vUv;

		void main() {

			vUv = uv;
			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,fragmentShader:`

		#include <common>

		varying vec2 vUv;

		uniform sampler2D tColor;
		uniform sampler2D tDepth;

		uniform float maxblur; // max blur amount
		uniform float aperture; // aperture - bigger values for shallower depth of field

		uniform float nearClip;
		uniform float farClip;

		uniform float focus;
		uniform float aspect;

		#include <packing>

		float getDepth( const in vec2 screenPosition ) {
			#if DEPTH_PACKING == 1
			return unpackRGBAToDepth( texture2D( tDepth, screenPosition ) );
			#else
			return texture2D( tDepth, screenPosition ).x;
			#endif
		}

		float getViewZ( const in float depth ) {
			#if PERSPECTIVE_CAMERA == 1
			return perspectiveDepthToViewZ( depth, nearClip, farClip );
			#else
			return orthographicDepthToViewZ( depth, nearClip, farClip );
			#endif
		}


		void main() {

			vec2 aspectcorrect = vec2( 1.0, aspect );

			float viewZ = getViewZ( getDepth( vUv ) );

			float factor = ( focus + viewZ ); // viewZ is <= 0, so this is a difference equation

			vec2 dofblur = vec2 ( clamp( factor * aperture, -maxblur, maxblur ) );

			vec2 dofblur9 = dofblur * 0.9;
			vec2 dofblur7 = dofblur * 0.7;
			vec2 dofblur4 = dofblur * 0.4;

			vec4 col = vec4( 0.0 );

			col += texture2D( tColor, vUv.xy );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.0,   0.4  ) * aspectcorrect ) * dofblur );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.15,  0.37 ) * aspectcorrect ) * dofblur );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.29,  0.29 ) * aspectcorrect ) * dofblur );
			col += texture2D( tColor, vUv.xy + ( vec2( -0.37,  0.15 ) * aspectcorrect ) * dofblur );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.40,  0.0  ) * aspectcorrect ) * dofblur );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.37, -0.15 ) * aspectcorrect ) * dofblur );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.29, -0.29 ) * aspectcorrect ) * dofblur );
			col += texture2D( tColor, vUv.xy + ( vec2( -0.15, -0.37 ) * aspectcorrect ) * dofblur );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.0,  -0.4  ) * aspectcorrect ) * dofblur );
			col += texture2D( tColor, vUv.xy + ( vec2( -0.15,  0.37 ) * aspectcorrect ) * dofblur );
			col += texture2D( tColor, vUv.xy + ( vec2( -0.29,  0.29 ) * aspectcorrect ) * dofblur );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.37,  0.15 ) * aspectcorrect ) * dofblur );
			col += texture2D( tColor, vUv.xy + ( vec2( -0.4,   0.0  ) * aspectcorrect ) * dofblur );
			col += texture2D( tColor, vUv.xy + ( vec2( -0.37, -0.15 ) * aspectcorrect ) * dofblur );
			col += texture2D( tColor, vUv.xy + ( vec2( -0.29, -0.29 ) * aspectcorrect ) * dofblur );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.15, -0.37 ) * aspectcorrect ) * dofblur );

			col += texture2D( tColor, vUv.xy + ( vec2(  0.15,  0.37 ) * aspectcorrect ) * dofblur9 );
			col += texture2D( tColor, vUv.xy + ( vec2( -0.37,  0.15 ) * aspectcorrect ) * dofblur9 );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.37, -0.15 ) * aspectcorrect ) * dofblur9 );
			col += texture2D( tColor, vUv.xy + ( vec2( -0.15, -0.37 ) * aspectcorrect ) * dofblur9 );
			col += texture2D( tColor, vUv.xy + ( vec2( -0.15,  0.37 ) * aspectcorrect ) * dofblur9 );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.37,  0.15 ) * aspectcorrect ) * dofblur9 );
			col += texture2D( tColor, vUv.xy + ( vec2( -0.37, -0.15 ) * aspectcorrect ) * dofblur9 );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.15, -0.37 ) * aspectcorrect ) * dofblur9 );

			col += texture2D( tColor, vUv.xy + ( vec2(  0.29,  0.29 ) * aspectcorrect ) * dofblur7 );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.40,  0.0  ) * aspectcorrect ) * dofblur7 );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.29, -0.29 ) * aspectcorrect ) * dofblur7 );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.0,  -0.4  ) * aspectcorrect ) * dofblur7 );
			col += texture2D( tColor, vUv.xy + ( vec2( -0.29,  0.29 ) * aspectcorrect ) * dofblur7 );
			col += texture2D( tColor, vUv.xy + ( vec2( -0.4,   0.0  ) * aspectcorrect ) * dofblur7 );
			col += texture2D( tColor, vUv.xy + ( vec2( -0.29, -0.29 ) * aspectcorrect ) * dofblur7 );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.0,   0.4  ) * aspectcorrect ) * dofblur7 );

			col += texture2D( tColor, vUv.xy + ( vec2(  0.29,  0.29 ) * aspectcorrect ) * dofblur4 );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.4,   0.0  ) * aspectcorrect ) * dofblur4 );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.29, -0.29 ) * aspectcorrect ) * dofblur4 );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.0,  -0.4  ) * aspectcorrect ) * dofblur4 );
			col += texture2D( tColor, vUv.xy + ( vec2( -0.29,  0.29 ) * aspectcorrect ) * dofblur4 );
			col += texture2D( tColor, vUv.xy + ( vec2( -0.4,   0.0  ) * aspectcorrect ) * dofblur4 );
			col += texture2D( tColor, vUv.xy + ( vec2( -0.29, -0.29 ) * aspectcorrect ) * dofblur4 );
			col += texture2D( tColor, vUv.xy + ( vec2(  0.0,   0.4  ) * aspectcorrect ) * dofblur4 );

			gl_FragColor = col / 41.0;
			gl_FragColor.a = 1.0;

		}`};class ui extends Ge{constructor(e,t,s){super(),this.scene=e,this.camera=t;const i=s.focus!==void 0?s.focus:1,o=s.aperture!==void 0?s.aperture:.025,a=s.maxblur!==void 0?s.maxblur:1;this._renderTargetDepth=new q(1,1,{minFilter:st,magFilter:st,type:Q}),this._renderTargetDepth.texture.name="BokehPass.depth",this._materialDepth=new ns,this._materialDepth.depthPacking=Ts,this._materialDepth.blending=de;const n=$.clone(Xe.uniforms);n.tDepth.value=this._renderTargetDepth.texture,n.focus.value=i,n.aspect.value=t.aspect,n.aperture.value=o,n.maxblur.value=a,n.nearClip.value=t.near,n.farClip.value=t.far,this.materialBokeh=new U({defines:Object.assign({},Xe.defines),uniforms:n,vertexShader:Xe.vertexShader,fragmentShader:Xe.fragmentShader}),this.uniforms=n,this._fsQuad=new Ve(this.materialBokeh),this._oldClearColor=new z}render(e,t,s){this.scene.overrideMaterial=this._materialDepth,e.getClearColor(this._oldClearColor);const i=e.getClearAlpha(),o=e.autoClear;e.autoClear=!1,e.setClearColor(16777215),e.setClearAlpha(1),e.setRenderTarget(this._renderTargetDepth),e.clear(),e.render(this.scene,this.camera),this.uniforms.tColor.value=s.texture,this.uniforms.nearClip.value=this.camera.near,this.uniforms.farClip.value=this.camera.far,this.renderToScreen?(e.setRenderTarget(null),this._fsQuad.render(e)):(e.setRenderTarget(t),e.clear(),this._fsQuad.render(e)),this.scene.overrideMaterial=null,e.setClearColor(this._oldClearColor),e.setClearAlpha(i),e.autoClear=o}setSize(e,t){this.materialBokeh.uniforms.aspect.value=e/t,this._renderTargetDepth.setSize(e,t)}dispose(){this._renderTargetDepth.dispose(),this._materialDepth.dispose(),this.materialBokeh.dispose(),this._fsQuad.dispose()}}const Ye={name:"OutputShader",uniforms:{tDiffuse:{value:null},toneMappingExposure:{value:1}},vertexShader:`
		precision highp float;

		uniform mat4 modelViewMatrix;
		uniform mat4 projectionMatrix;

		attribute vec3 position;
		attribute vec2 uv;

		varying vec2 vUv;

		void main() {

			vUv = uv;
			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,fragmentShader:`

		precision highp float;

		uniform sampler2D tDiffuse;

		#include <tonemapping_pars_fragment>
		#include <colorspace_pars_fragment>

		varying vec2 vUv;

		void main() {

			gl_FragColor = texture2D( tDiffuse, vUv );

			// tone mapping

			#ifdef LINEAR_TONE_MAPPING

				gl_FragColor.rgb = LinearToneMapping( gl_FragColor.rgb );

			#elif defined( REINHARD_TONE_MAPPING )

				gl_FragColor.rgb = ReinhardToneMapping( gl_FragColor.rgb );

			#elif defined( CINEON_TONE_MAPPING )

				gl_FragColor.rgb = CineonToneMapping( gl_FragColor.rgb );

			#elif defined( ACES_FILMIC_TONE_MAPPING )

				gl_FragColor.rgb = ACESFilmicToneMapping( gl_FragColor.rgb );

			#elif defined( AGX_TONE_MAPPING )

				gl_FragColor.rgb = AgXToneMapping( gl_FragColor.rgb );

			#elif defined( NEUTRAL_TONE_MAPPING )

				gl_FragColor.rgb = NeutralToneMapping( gl_FragColor.rgb );

			#elif defined( CUSTOM_TONE_MAPPING )

				gl_FragColor.rgb = CustomToneMapping( gl_FragColor.rgb );

			#endif

			// color space

			#ifdef SRGB_TRANSFER

				gl_FragColor = sRGBTransferOETF( gl_FragColor );

			#endif

		}`};class di extends Ge{constructor(){super(),this.isOutputPass=!0,this.uniforms=$.clone(Ye.uniforms),this.material=new Ds({name:Ye.name,uniforms:this.uniforms,vertexShader:Ye.vertexShader,fragmentShader:Ye.fragmentShader}),this._fsQuad=new Ve(this.material),this._outputColorSpace=null,this._toneMapping=null}render(e,t,s){this.uniforms.tDiffuse.value=s.texture,this.uniforms.toneMappingExposure.value=e.toneMappingExposure,(this._outputColorSpace!==e.outputColorSpace||this._toneMapping!==e.toneMapping)&&(this._outputColorSpace=e.outputColorSpace,this._toneMapping=e.toneMapping,this.material.defines={},ks.getTransfer(this._outputColorSpace)===Cs&&(this.material.defines.SRGB_TRANSFER=""),this._toneMapping===Es?this.material.defines.LINEAR_TONE_MAPPING="":this._toneMapping===Ps?this.material.defines.REINHARD_TONE_MAPPING="":this._toneMapping===As?this.material.defines.CINEON_TONE_MAPPING="":this._toneMapping===rs?this.material.defines.ACES_FILMIC_TONE_MAPPING="":this._toneMapping===zs?this.material.defines.AGX_TONE_MAPPING="":this._toneMapping===Rs?this.material.defines.NEUTRAL_TONE_MAPPING="":this._toneMapping===Us&&(this.material.defines.CUSTOM_TONE_MAPPING=""),this.material.needsUpdate=!0),this.renderToScreen===!0?(e.setRenderTarget(null),this._fsQuad.render(e)):(e.setRenderTarget(t),this.clear&&e.clear(e.autoClearColor,e.autoClearDepth,e.autoClearStencil),this._fsQuad.render(e))}dispose(){this.material.dispose(),this._fsQuad.dispose()}}class fi extends Ge{constructor(e,t,s=0,i=0){super(),this.scene=e,this.camera=t,this.sampleLevel=4,this.unbiased=!0,this.stencilBuffer=!1,this.clearColor=s,this.clearAlpha=i,this._sampleRenderTarget=null,this._oldClearColor=new z,this._copyUniforms=$.clone(X.uniforms),this._copyMaterial=new U({uniforms:this._copyUniforms,vertexShader:X.vertexShader,fragmentShader:X.fragmentShader,transparent:!0,depthTest:!1,depthWrite:!1,premultipliedAlpha:!0,blending:j}),this._fsQuad=new Ve(this._copyMaterial)}dispose(){this._sampleRenderTarget&&(this._sampleRenderTarget.dispose(),this._sampleRenderTarget=null),this._copyMaterial.dispose(),this._fsQuad.dispose()}setSize(e,t){this._sampleRenderTarget&&this._sampleRenderTarget.setSize(e,t)}render(e,t,s){this._sampleRenderTarget||(this._sampleRenderTarget=new q(s.width,s.height,{type:Q,stencilBuffer:this.stencilBuffer}),this._sampleRenderTarget.texture.name="SSAARenderPass.sample");const i=mi[Math.max(0,Math.min(this.sampleLevel,5))],o=e.autoClear;e.autoClear=!1,e.getClearColor(this._oldClearColor);const a=e.getClearAlpha(),n=1/i.length,r=1/32;this._copyUniforms.tDiffuse.value=this._sampleRenderTarget.texture;const h={fullWidth:s.width,fullHeight:s.height,offsetX:0,offsetY:0,width:s.width,height:s.height},c=Object.assign({},this.camera.view);c.enabled&&Object.assign(h,c);for(let d=0;d<i.length;d++){const f=i[d];this.camera.setViewOffset&&this.camera.setViewOffset(h.fullWidth,h.fullHeight,h.offsetX+f[0]*.0625,h.offsetY+f[1]*.0625,h.width,h.height);let p=n;if(this.unbiased){const u=-.5+(d+.5)/i.length;p+=r*u}this._copyUniforms.opacity.value=p,e.setClearColor(this.clearColor,this.clearAlpha),e.setRenderTarget(this._sampleRenderTarget),e.clear(),e.render(this.scene,this.camera),e.setRenderTarget(this.renderToScreen?null:t),d===0&&(e.setClearColor(0,0),e.clear()),this._fsQuad.render(e)}this.camera.setViewOffset&&c.enabled?this.camera.setViewOffset(c.fullWidth,c.fullHeight,c.offsetX,c.offsetY,c.width,c.height):this.camera.clearViewOffset&&this.camera.clearViewOffset(),e.autoClear=o,e.setClearColor(this._oldClearColor,a)}}const mi=[[[0,0]],[[4,4],[-4,-4]],[[-2,-6],[6,-2],[-6,2],[2,6]],[[1,-3],[-1,3],[5,1],[-3,-5],[-5,5],[-7,-1],[3,7],[7,-7]],[[1,1],[-1,-3],[-3,2],[4,-1],[-5,-2],[2,5],[5,3],[3,-5],[-2,6],[0,-7],[-4,-6],[-6,4],[-8,0],[7,-4],[6,7],[-7,-8]],[[-4,-7],[-7,-5],[-3,-5],[-5,-4],[-1,-4],[-2,-2],[-6,-1],[-4,0],[-7,1],[-1,2],[-6,3],[-3,3],[-7,6],[-3,6],[-5,7],[-1,7],[5,-7],[1,-6],[6,-5],[4,-4],[2,-3],[7,-2],[1,-1],[4,-1],[2,1],[6,2],[0,4],[4,4],[2,5],[7,5],[5,6],[3,7]]];class pi extends fi{constructor(e,t,s,i){super(e,t,s,i),this.sampleLevel=0,this.accumulate=!1,this.accumulateIndex=-1,this._sampleRenderTarget=null,this._holdRenderTarget=null}render(e,t,s,i){if(this.accumulate===!1){super.render(e,t,s,i),this.accumulateIndex=-1;return}const o=vi[5];this._sampleRenderTarget===null&&(this._sampleRenderTarget=new q(s.width,s.height,{type:Q}),this._sampleRenderTarget.texture.name="TAARenderPass.sample"),this._holdRenderTarget===null&&(this._holdRenderTarget=new q(s.width,s.height,{type:Q,depthBuffer:!1}),this._holdRenderTarget.texture.name="TAARenderPass.hold"),this.accumulateIndex===-1&&(super.render(e,this._holdRenderTarget,s,i),this.accumulateIndex=0);const a=e.autoClear;e.autoClear=!1,e.getClearColor(this._oldClearColor);const n=e.getClearAlpha(),r=1/o.length;if(this.accumulateIndex>=0&&this.accumulateIndex<o.length){this._copyUniforms.opacity.value=r,this._copyUniforms.tDiffuse.value=t.texture;const c=Math.pow(2,this.sampleLevel);for(let d=0;d<c;d++){const f=this.accumulateIndex,p=o[f];if(this.camera.setViewOffset&&this.camera.setViewOffset(s.width,s.height,p[0]*.0625,p[1]*.0625,s.width,s.height),e.setRenderTarget(t),e.setClearColor(this.clearColor,this.clearAlpha),e.clear(),e.render(this.scene,this.camera),e.setRenderTarget(this._sampleRenderTarget),this.accumulateIndex===0&&(e.setClearColor(0,0),e.clear()),this._fsQuad.render(e),this.accumulateIndex++,this.accumulateIndex>=o.length)break}this.camera.clearViewOffset&&this.camera.clearViewOffset()}e.setClearColor(this.clearColor,this.clearAlpha);const h=this.accumulateIndex*r;h>0&&(this._copyUniforms.opacity.value=1,this._copyUniforms.tDiffuse.value=this._sampleRenderTarget.texture,e.setRenderTarget(t),e.clear(),this._fsQuad.render(e)),h<1&&(this._copyUniforms.opacity.value=1-h,this._copyUniforms.tDiffuse.value=this._holdRenderTarget.texture,e.setRenderTarget(t),this._fsQuad.render(e)),e.autoClear=a,e.setClearColor(this._oldClearColor,n)}dispose(){super.dispose(),this._holdRenderTarget&&this._holdRenderTarget.dispose()}}const vi=[[[0,0]],[[4,4],[-4,-4]],[[-2,-6],[6,-2],[-6,2],[2,6]],[[1,-3],[-1,3],[5,1],[-3,-5],[-5,5],[-7,-1],[3,7],[7,-7]],[[1,1],[-1,-3],[-3,2],[4,-1],[-5,-2],[2,5],[5,3],[3,-5],[-2,6],[0,-7],[-4,-6],[-6,4],[-8,0],[7,-4],[6,7],[-7,-8]],[[-4,-7],[-7,-5],[-3,-5],[-5,-4],[-1,-4],[-2,-2],[-6,-1],[-4,0],[-7,1],[-1,2],[-6,3],[-3,3],[-7,6],[-3,6],[-5,7],[-1,7],[5,-7],[1,-6],[6,-5],[4,-4],[2,-3],[7,-2],[1,-1],[4,-1],[2,1],[6,2],[0,4],[4,4],[2,5],[7,5],[5,6],[3,7]]],gi={name:"FXAAShader",uniforms:{tDiffuse:{value:null},resolution:{value:new B(1/1024,1/512)}},vertexShader:`

		varying vec2 vUv;

		void main() {

			vUv = uv;
			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,fragmentShader:`

		uniform sampler2D tDiffuse;
		uniform vec2 resolution;
		varying vec2 vUv;

		#define EDGE_STEP_COUNT 6
		#define EDGE_GUESS 8.0
		#define EDGE_STEPS 1.0, 1.5, 2.0, 2.0, 2.0, 4.0
		const float edgeSteps[EDGE_STEP_COUNT] = float[EDGE_STEP_COUNT]( EDGE_STEPS );

		float _ContrastThreshold = 0.0312;
		float _RelativeThreshold = 0.063;
		float _SubpixelBlending = 1.0;

		vec4 Sample( sampler2D  tex2D, vec2 uv ) {

			return texture( tex2D, uv );

		}

		float SampleLuminance( sampler2D tex2D, vec2 uv ) {

			return dot( Sample( tex2D, uv ).rgb, vec3( 0.3, 0.59, 0.11 ) );

		}

		float SampleLuminance( sampler2D tex2D, vec2 texSize, vec2 uv, float uOffset, float vOffset ) {

			uv += texSize * vec2(uOffset, vOffset);
			return SampleLuminance(tex2D, uv);

		}

		struct LuminanceData {

			float m, n, e, s, w;
			float ne, nw, se, sw;
			float highest, lowest, contrast;

		};

		LuminanceData SampleLuminanceNeighborhood( sampler2D tex2D, vec2 texSize, vec2 uv ) {

			LuminanceData l;
			l.m = SampleLuminance( tex2D, uv );
			l.n = SampleLuminance( tex2D, texSize, uv,  0.0,  1.0 );
			l.e = SampleLuminance( tex2D, texSize, uv,  1.0,  0.0 );
			l.s = SampleLuminance( tex2D, texSize, uv,  0.0, -1.0 );
			l.w = SampleLuminance( tex2D, texSize, uv, -1.0,  0.0 );

			l.ne = SampleLuminance( tex2D, texSize, uv,  1.0,  1.0 );
			l.nw = SampleLuminance( tex2D, texSize, uv, -1.0,  1.0 );
			l.se = SampleLuminance( tex2D, texSize, uv,  1.0, -1.0 );
			l.sw = SampleLuminance( tex2D, texSize, uv, -1.0, -1.0 );

			l.highest = max( max( max( max( l.n, l.e ), l.s ), l.w ), l.m );
			l.lowest = min( min( min( min( l.n, l.e ), l.s ), l.w ), l.m );
			l.contrast = l.highest - l.lowest;
			return l;

		}

		bool ShouldSkipPixel( LuminanceData l ) {

			float threshold = max( _ContrastThreshold, _RelativeThreshold * l.highest );
			return l.contrast < threshold;

		}

		float DeterminePixelBlendFactor( LuminanceData l ) {

			float f = 2.0 * ( l.n + l.e + l.s + l.w );
			f += l.ne + l.nw + l.se + l.sw;
			f *= 1.0 / 12.0;
			f = abs( f - l.m );
			f = clamp( f / l.contrast, 0.0, 1.0 );

			float blendFactor = smoothstep( 0.0, 1.0, f );
			return blendFactor * blendFactor * _SubpixelBlending;

		}

		struct EdgeData {

			bool isHorizontal;
			float pixelStep;
			float oppositeLuminance, gradient;

		};

		EdgeData DetermineEdge( vec2 texSize, LuminanceData l ) {

			EdgeData e;
			float horizontal =
				abs( l.n + l.s - 2.0 * l.m ) * 2.0 +
				abs( l.ne + l.se - 2.0 * l.e ) +
				abs( l.nw + l.sw - 2.0 * l.w );
			float vertical =
				abs( l.e + l.w - 2.0 * l.m ) * 2.0 +
				abs( l.ne + l.nw - 2.0 * l.n ) +
				abs( l.se + l.sw - 2.0 * l.s );
			e.isHorizontal = horizontal >= vertical;

			float pLuminance = e.isHorizontal ? l.n : l.e;
			float nLuminance = e.isHorizontal ? l.s : l.w;
			float pGradient = abs( pLuminance - l.m );
			float nGradient = abs( nLuminance - l.m );

			e.pixelStep = e.isHorizontal ? texSize.y : texSize.x;

			if (pGradient < nGradient) {

				e.pixelStep = -e.pixelStep;
				e.oppositeLuminance = nLuminance;
				e.gradient = nGradient;

			} else {

				e.oppositeLuminance = pLuminance;
				e.gradient = pGradient;

			}

			return e;

		}

		float DetermineEdgeBlendFactor( sampler2D  tex2D, vec2 texSize, LuminanceData l, EdgeData e, vec2 uv ) {

			vec2 uvEdge = uv;
			vec2 edgeStep;
			if (e.isHorizontal) {

				uvEdge.y += e.pixelStep * 0.5;
				edgeStep = vec2( texSize.x, 0.0 );

			} else {

				uvEdge.x += e.pixelStep * 0.5;
				edgeStep = vec2( 0.0, texSize.y );

			}

			float edgeLuminance = ( l.m + e.oppositeLuminance ) * 0.5;
			float gradientThreshold = e.gradient * 0.25;

			vec2 puv = uvEdge + edgeStep * edgeSteps[0];
			float pLuminanceDelta = SampleLuminance( tex2D, puv ) - edgeLuminance;
			bool pAtEnd = abs( pLuminanceDelta ) >= gradientThreshold;

			for ( int i = 1; i < EDGE_STEP_COUNT && !pAtEnd; i++ ) {

				puv += edgeStep * edgeSteps[i];
				pLuminanceDelta = SampleLuminance( tex2D, puv ) - edgeLuminance;
				pAtEnd = abs( pLuminanceDelta ) >= gradientThreshold;

			}

			if ( !pAtEnd ) {

				puv += edgeStep * EDGE_GUESS;

			}

			vec2 nuv = uvEdge - edgeStep * edgeSteps[0];
			float nLuminanceDelta = SampleLuminance( tex2D, nuv ) - edgeLuminance;
			bool nAtEnd = abs( nLuminanceDelta ) >= gradientThreshold;

			for ( int i = 1; i < EDGE_STEP_COUNT && !nAtEnd; i++ ) {

				nuv -= edgeStep * edgeSteps[i];
				nLuminanceDelta = SampleLuminance( tex2D, nuv ) - edgeLuminance;
				nAtEnd = abs( nLuminanceDelta ) >= gradientThreshold;

			}

			if ( !nAtEnd ) {

				nuv -= edgeStep * EDGE_GUESS;

			}

			float pDistance, nDistance;
			if ( e.isHorizontal ) {

				pDistance = puv.x - uv.x;
				nDistance = uv.x - nuv.x;

			} else {

				pDistance = puv.y - uv.y;
				nDistance = uv.y - nuv.y;

			}

			float shortestDistance;
			bool deltaSign;
			if ( pDistance <= nDistance ) {

				shortestDistance = pDistance;
				deltaSign = pLuminanceDelta >= 0.0;

			} else {

				shortestDistance = nDistance;
				deltaSign = nLuminanceDelta >= 0.0;

			}

			if ( deltaSign == ( l.m - edgeLuminance >= 0.0 ) ) {

				return 0.0;

			}

			return 0.5 - shortestDistance / ( pDistance + nDistance );

		}

		vec4 ApplyFXAA( sampler2D  tex2D, vec2 texSize, vec2 uv ) {

			LuminanceData luminance = SampleLuminanceNeighborhood( tex2D, texSize, uv );
			if ( ShouldSkipPixel( luminance ) ) {

				return Sample( tex2D, uv );

			}

			float pixelBlend = DeterminePixelBlendFactor( luminance );
			EdgeData edge = DetermineEdge( texSize, luminance );
			float edgeBlend = DetermineEdgeBlendFactor( tex2D, texSize, luminance, edge, uv );
			float finalBlend = max( pixelBlend, edgeBlend );

			if (edge.isHorizontal) {

				uv.y += edge.pixelStep * finalBlend;

			} else {

				uv.x += edge.pixelStep * finalBlend;

			}

			return Sample( tex2D, uv );

		}

		void main() {

			gl_FragColor = ApplyFXAA( tDiffuse, resolution.xy, vUv );

		}`};class yi extends Fe{constructor(e=document.createElement("div")){super(),this.isCSS2DObject=!0,this.element=e,this.element.style.position="absolute",this.element.style.userSelect="none",this.element.setAttribute("draggable",!1),this.center=new B(.5,.5),this.rotation2D=0,this.addEventListener("removed",function(){this.traverse(function(t){t.element&&t.element instanceof t.element.ownerDocument.defaultView.Element&&t.element.parentNode!==null&&t.element.remove()})})}copy(e,t){return super.copy(e,t),this.element=e.element.cloneNode(!0),this.center=e.center,this.rotation2D=e.rotation2D,this}}const me=new T,jt=new I,Ht=new I,Wt=new T,$t=new T;class xi{constructor(e={}){const t=this;let s,i,o,a;const n={objects:new WeakMap},r=e.element!==void 0?e.element:document.createElement("div");r.style.overflow="hidden",this.domElement=r,this.sortObjects=!0,this.getSize=function(){return{width:s,height:i}},this.render=function(u,m){u.matrixWorldAutoUpdate===!0&&u.updateMatrixWorld(),m.parent===null&&m.matrixWorldAutoUpdate===!0&&m.updateMatrixWorld(),jt.copy(m.matrixWorldInverse),Ht.multiplyMatrices(m.projectionMatrix,jt),c(u,u,m),this.sortObjects&&p(u)},this.setSize=function(u,m){s=u,i=m,o=s/2,a=i/2,r.style.width=u+"px",r.style.height=m+"px"};function h(u){u.isCSS2DObject&&(u.element.style.display="none");for(let m=0,v=u.children.length;m<v;m++)h(u.children[m])}function c(u,m,v){if(u.visible===!1){h(u);return}if(u.isCSS2DObject){me.setFromMatrixPosition(u.matrixWorld),me.applyMatrix4(Ht);const g=me.z>=-1&&me.z<=1&&u.layers.test(v.layers)===!0,y=u.element;if(y.style.display=g===!0?"":"none",g===!0){u.onBeforeRender(t,m,v);const b=100*u.center.x,M=100*u.center.y;y.style.transformOrigin=`${b}% ${M}%`;const E=-u.rotation2D,k=me.x*o+o,P=-me.y*a+a;y.style.transform=`translate(${-b}%, ${-M}%) translate(${k}px, ${P}px) rotate(${E}rad)`,y.parentNode!==r&&r.appendChild(y),u.onAfterRender(t,m,v)}const w={distanceToCameraSquared:d(v,u)};n.objects.set(u,w)}for(let g=0,y=u.children.length;g<y;g++)c(u.children[g],m,v)}function d(u,m){return Wt.setFromMatrixPosition(u.matrixWorld),$t.setFromMatrixPosition(m.matrixWorld),Wt.distanceToSquared($t)}function f(u){const m=[];return u.traverseVisible(function(v){v.isCSS2DObject&&m.push(v)}),m}function p(u){const m=f(u).sort(function(g,y){if(g.renderOrder!==y.renderOrder)return y.renderOrder-g.renderOrder;const w=n.objects.get(g).distanceToCameraSquared,b=n.objects.get(y).distanceToCameraSquared;return w-b}),v=m.length;for(let g=0,y=m.length;g<y;g++)m[g].element.style.zIndex=v-g}}}const Y=`
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`,ds=`
  float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float vnoise(vec3 p) {
    vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float n000 = hash13(i), n100 = hash13(i + vec3(1,0,0)), n010 = hash13(i + vec3(0,1,0)), n110 = hash13(i + vec3(1,1,0));
    float n001 = hash13(i + vec3(0,0,1)), n101 = hash13(i + vec3(1,0,1)), n011 = hash13(i + vec3(0,1,1)), n111 = hash13(i + vec3(1,1,1));
    return mix(mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y), mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z);
  }
  float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }
`;function wi(l,e,t){return new U({uniforms:{uTime:{value:0},uState:{value:e},uCount:{value:t},uBase:{value:l.conduit.clone()},uHappened:{value:l.happened.clone()},uDefended:{value:l.defended.clone()},uEncrypted:{value:l.encrypted.clone()},uDim:{value:l.muted.clone()},uIntensity:{value:1}},vertexShader:`
      attribute float aLink; attribute float aU; attribute float aLen;
      uniform sampler2D uState; uniform float uCount;
      varying float vU; varying float vLen; varying vec4 vState; varying vec3 vNormal; varying vec3 vView;
      void main() {
        vU = aU; vLen = aLen;
        vState = texture2D(uState, vec2((aLink + 0.5) / uCount, 0.5));
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal); vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,fragmentShader:`
      uniform float uTime; uniform vec3 uBase; uniform vec3 uHappened; uniform vec3 uDefended; uniform vec3 uEncrypted; uniform vec3 uDim; uniform float uIntensity;
      varying float vU; varying float vLen; varying vec4 vState; varying vec3 vNormal; varying vec3 vView;
      void main() {
        float load = vState.r; float state = floor(vState.g + 0.5); float hot = vState.b; float inspected = vState.a;
        float rim = pow(1.0 - abs(dot(vNormal, vView)), 2.0);
        float speed = 0.6 + load * 2.6;
        float dashes = smoothstep(0.55, 0.95, fract(vU * vLen * 0.55 - uTime * speed));
        vec3 col = uBase; float glow = 0.25 + 0.75 * dashes * (0.35 + load);
        if (state > 2.5) { col = uHappened; glow *= 0.6 + 0.4 * step(0.5, fract(uTime * 7.0)); }
        else if (state > 1.5) { col = mix(uBase, uEncrypted, 0.85); }
        else if (state > 0.5) {
          col = uDim; glow = 0.18;
          if (abs(vU - 0.5) < 0.06) discard;
        }
        col = mix(col, uHappened, hot);
        col = mix(col, uDefended, inspected * 0.5 * (0.5 + 0.5 * sin(uTime * 4.0 + vU * 20.0)));
        gl_FragColor = vec4(col * (glow + rim * 0.9) * uIntensity * 1.6, 0.45 + 0.55 * (glow + rim));
        ${Y}
      }`,transparent:!0,depthWrite:!1,blending:j})}function qt(l){return new U({uniforms:{uTime:{value:0},uColor:{value:l.clone()},uHit:{value:-10},uHitDir:{value:new T(0,1,0)},uAlpha:{value:1}},vertexShader:`
      varying vec3 vNormal; varying vec3 vView; varying vec3 vLocal; varying vec2 vUv;
      void main() { vUv = uv; vLocal = normalize(position); vec4 mv = modelViewMatrix * vec4(position, 1.0); vNormal = normalize(normalMatrix * normal); vView = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,fragmentShader:`
      uniform float uTime; uniform vec3 uColor; uniform float uHit; uniform vec3 uHitDir; uniform float uAlpha;
      varying vec3 vNormal; varying vec3 vView; varying vec3 vLocal; varying vec2 vUv;
      float hexEdge(vec2 p) {
        p *= vec2(14.0, 8.0); vec2 r = vec2(1.0, 1.732); vec2 h = r * 0.5;
        vec2 a = mod(p, r) - h; vec2 b = mod(p - h, r) - h; vec2 g = dot(a, a) < dot(b, b) ? a : b;
        vec2 q = abs(g); return smoothstep(0.42, 0.5, max(q.x * 0.866 + q.y * 0.5, q.y));
      }
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 2.4);
        float hex = hexEdge(vUv);
        float age = uTime - uHit; float d = acos(clamp(dot(vLocal, normalize(uHitDir)), -1.0, 1.0));
        float ripple = age > 0.0 && age < 1.6 ? smoothstep(0.25, 0.0, abs(d - age * 2.2)) * (1.0 - age / 1.6) : 0.0;
        float pulse = 0.85 + 0.15 * sin(uTime * 2.0 + vLocal.y * 6.0);
        float a = (fres * 0.85 + hex * 0.22 * pulse + ripple * 1.4) * uAlpha;
        gl_FragColor = vec4(uColor * (0.6 + fres + ripple * 2.0), a);
        ${Y}
      }`,transparent:!0,depthWrite:!1,blending:j,side:xe})}function bi(l){return new U({uniforms:{uProgress:{value:0},uColor:{value:l.clone()}},vertexShader:"varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",fragmentShader:`
      uniform float uProgress; uniform vec3 uColor; varying vec2 vUv;
      void main() {
        float r = length(vUv - 0.5) * 2.0; float ring = uProgress;
        float band = smoothstep(0.09, 0.0, abs(r - ring)) + 0.35 * smoothstep(0.25, 0.0, abs(r - ring * 0.8));
        float a = band * (1.0 - uProgress) * (r < 1.0 ? 1.0 : 0.0);
        gl_FragColor = vec4(uColor * 2.2, a);
        ${Y}
      }`,transparent:!0,depthWrite:!1,blending:j,side:xe})}function Mi(l){return new U({uniforms:{uTime:{value:0},uColor:{value:l.clone()},uConfidence:{value:.5},uReveal:{value:0}},vertexShader:`
      varying vec2 vUv; varying vec3 vNormal; varying vec3 vView; varying vec3 vWorld;
      void main() { vUv = uv; vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xyz; vec4 mv = viewMatrix * world; vNormal = normalize(normalMatrix * normal); vView = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,fragmentShader:`
      uniform float uTime; uniform vec3 uColor; uniform float uConfidence; uniform float uReveal;
      varying vec2 vUv; varying vec3 vNormal; varying vec3 vView; varying vec3 vWorld;
      ${ds}
      void main() {
        float along = vUv.y;
        if (along > uReveal) discard;
        float facing = abs(dot(normalize(vNormal), normalize(vView)));
        float body = pow(facing, 1.5);
        float n = fbm(vec3(vWorld.xz * 0.6, along * 4.0 - uTime * 1.4));
        float bands = 0.55 + 0.45 * sin((along * 18.0 - uTime * 5.0));
        float a = body * (0.25 + 0.75 * n) * bands * (0.12 + 0.88 * uConfidence) * smoothstep(0.0, 0.08, along) * smoothstep(uReveal, uReveal - 0.05, along);
        gl_FragColor = vec4(uColor * (1.2 + n), a * 0.85);
        ${Y}
      }`,transparent:!0,depthWrite:!1,blending:j,side:xe})}function Qt(l){return new U({uniforms:{uTime:{value:0},uColor:{value:l.clone()},uAlpha:{value:1},uGlitch:{value:.3}},vertexShader:`
      uniform float uTime; uniform float uGlitch; varying vec3 vNormal; varying vec3 vView; varying float vY;
      float h(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        float slice = floor(world.y * 9.0 + floor(uTime * 12.0));
        float glitch = step(0.93, h(slice + floor(uTime * 6.0))) * (h(slice) - 0.5) * 0.35 * uGlitch;
        world.x += glitch;
        vY = world.y; vec4 mv = viewMatrix * world; vNormal = normalize(normalMatrix * normal); vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,fragmentShader:`
      uniform float uTime; uniform vec3 uColor; uniform float uAlpha; varying vec3 vNormal; varying vec3 vView; varying float vY;
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 1.8);
        float scan = 0.55 + 0.45 * smoothstep(0.3, 0.7, fract(vY * 14.0 - uTime * 1.5));
        float flicker = 0.85 + 0.15 * sin(uTime * 37.0) * sin(uTime * 13.0);
        float a = (0.18 + fres * 0.9) * scan * flicker * uAlpha;
        gl_FragColor = vec4(uColor * (1.1 + fres * 1.5), a);
        ${Y}
      }`,transparent:!0,depthWrite:!1,blending:j})}function _i(l,e){const t={uDissolve:{value:0},uEdge:{value:e.clone()}};return l.onBeforeCompile=s=>{Object.assign(s.uniforms,t),s.vertexShader=s.vertexShader.replace("#include <common>",`#include <common>
varying vec3 vDissolvePos;`).replace("#include <worldpos_vertex>",`#include <worldpos_vertex>
        #ifdef USE_INSTANCING
          vDissolvePos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vDissolvePos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`),s.fragmentShader=s.fragmentShader.replace("#include <common>",`#include <common>
uniform float uDissolve; uniform vec3 uEdge; varying vec3 vDissolvePos;
${ds}`).replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
        float dn = fbm(vDissolvePos * 2.2);
        if (uDissolve > 0.001 && dn < uDissolve) discard;
        float edge = uDissolve > 0.001 ? smoothstep(uDissolve + 0.08, uDissolve, dn) : 0.0;
        totalEmissiveRadiance += uEdge * edge * 3.0;`)},l.customProgramCacheKey=()=>"dissolve",l.userData.dissolve=t,t}function Si(l){return new U({uniforms:{uHead:{value:0},uTail:{value:.35},uWidth:{value:.22},uColor:{value:l.clone()},uFade:{value:1}},vertexShader:`
      attribute vec3 aTangent; attribute float aSide; attribute float aU; uniform float uWidth; varying float vU; varying float vSide;
      void main() {
        vU = aU; vSide = aSide;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vec3 toCam = normalize(cameraPosition - world.xyz);
        vec3 side = normalize(cross(aTangent, toCam));
        world.xyz += side * aSide * uWidth;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,fragmentShader:`
      uniform float uHead; uniform float uTail; uniform vec3 uColor; uniform float uFade; varying float vU; varying float vSide;
      void main() {
        if (vU > uHead) discard;
        float t = clamp((vU - (uHead - uTail)) / max(uTail, 0.0001), 0.0, 1.0);
        float core = 1.0 - abs(vSide);
        float a = pow(t, 1.6) * (0.35 + 0.65 * core) * uFade;
        float headGlow = smoothstep(0.96, 1.0, t) * 2.5;
        gl_FragColor = vec4(uColor * (1.4 + headGlow + core), a);
        ${Y}
      }`,transparent:!0,depthWrite:!1,blending:j,side:xe})}function Ti(l,e,t=!0){return new U({uniforms:{uTop:{value:l.clone()},uHorizon:{value:e.clone()},uTime:{value:0},uStars:{value:t?1:0}},vertexShader:"varying vec3 vDir; void main() { vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }",fragmentShader:`
      uniform vec3 uTop; uniform vec3 uHorizon; uniform float uTime; uniform float uStars; varying vec3 vDir;
      float h(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      void main() {
        float y = clamp(vDir.y, -0.2, 1.0);
        vec3 col = mix(uHorizon, uTop, smoothstep(-0.05, 0.6, y));
        vec3 cell = floor(vDir * 260.0);
        float star = step(0.9975, h(cell)) * smoothstep(0.02, 0.3, y) * uStars;
        col += star * (0.6 + 0.4 * sin(uTime * 2.0 + h(cell + 1.0) * 30.0)) * vec3(0.9);
        gl_FragColor = vec4(col, 1.0);
        ${Y}
      }`,side:ls,depthWrite:!1})}const Ie={uniforms:{color:{value:null},tDiffuse:{value:null},textureMatrix:{value:null},uGround:{value:new z},uGrid:{value:new z},uTime:{value:0},uReflect:{value:.35}},vertexShader:`
    uniform mat4 textureMatrix; varying vec4 vUvR; varying vec3 vWorld;
    void main() { vUvR = textureMatrix * vec4(position, 1.0); vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,fragmentShader:`
    uniform sampler2D tDiffuse; uniform vec3 uGround; uniform vec3 uGrid; uniform float uTime; uniform float uReflect;
    varying vec4 vUvR; varying vec3 vWorld;
    float gridLine(vec2 p, float scale) { vec2 g = abs(fract(p / scale - 0.5) - 0.5) / fwidth(p / scale); return 1.0 - min(min(g.x, g.y), 1.0); }
    void main() {
      vec2 uv = vUvR.xy / vUvR.w; vec3 refl = vec3(0.0);
      vec2 px = vec2(0.0025, 0.0025);
      refl += texture2D(tDiffuse, uv).rgb * 0.4;
      refl += texture2D(tDiffuse, uv + vec2(px.x, 0.0)).rgb * 0.15; refl += texture2D(tDiffuse, uv - vec2(px.x, 0.0)).rgb * 0.15;
      refl += texture2D(tDiffuse, uv + vec2(0.0, px.y)).rgb * 0.15; refl += texture2D(tDiffuse, uv - vec2(0.0, px.y)).rgb * 0.15;
      float d = length(vWorld.xz);
      float fade = exp(-d * 0.012);
      float minor = gridLine(vWorld.xz, 1.7) * 0.1; float major = gridLine(vWorld.xz, 8.5) * 0.32;
      vec3 col = uGround + uGrid * (minor + major) * fade * 0.55 + refl * uReflect * fade;
      gl_FragColor = vec4(col, 1.0);
      ${Y}
    }`};function Di(l){const e=new U({uniforms:$.clone(Ie.uniforms),vertexShader:Ie.vertexShader,fragmentShader:Ie.fragmentShader});return e.uniforms.uGround.value.copy(l.ground),e.uniforms.uGrid.value.copy(l.grid),e.uniforms.uReflect.value=0,e.uniforms.textureMatrix.value=new I,e.uniforms.tDiffuse.value=new zt(new Uint8Array([0,0,0,255]),1,1),e.uniforms.tDiffuse.value.needsUpdate=!0,e}function ki(l,e=1){return new U({uniforms:{uTime:{value:0},uPixelRatio:{value:e},uScale:{value:380},uColors:{value:[l.happened,l.encrypted,l.happened,l.happened,l.defended,l.conduit].map(t=>t.clone())}},vertexShader:`
      attribute vec3 aVel; attribute float aBirth; attribute float aLife; attribute float aSize; attribute float aKind;
      uniform float uTime; uniform float uPixelRatio; uniform float uScale;
      varying float vKind; varying float vAge;
      void main() {
        float age = uTime - aBirth;
        vKind = aKind; vAge = aLife > 0.0 ? age / aLife : 2.0;
        if (age < 0.0 || age > aLife) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
        vec3 p = position + aVel * age;
        if (aKind < 0.5 || (aKind > 1.5 && aKind < 2.5)) p.y -= 2.4 * age * age;
        if (aKind > 4.5) { p.x += sin(uTime * 0.4 + position.z) * 0.6; p.y += sin(uTime * 0.7 + position.x) * 0.4; }
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = aSize * uPixelRatio * uScale / max(-mv.z, 0.1);
        gl_Position = projectionMatrix * mv;
      }`,fragmentShader:`
      uniform vec3 uColors[6]; varying float vKind; varying float vAge;
      float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0; p.y = -p.y;
        int k = int(vKind + 0.5);
        float a;
        if (k == 1) {
          float body = sdBox(p - vec2(0.0, -0.28), vec2(0.5, 0.38));
          float shackle = abs(length(p - vec2(0.0, 0.18)) - 0.32) - 0.08;
          shackle = max(shackle, -(p.y - 0.12));
          a = 1.0 - smoothstep(0.0, 0.06, min(body, shackle));
        } else if (k == 2) {
          a = 1.0 - smoothstep(0.0, 0.05, abs(p.x) + abs(p.y) * 0.6 - 0.55);
        } else {
          a = smoothstep(1.0, 0.0, length(p));
          a *= a;
        }
        float fade = 1.0 - smoothstep(0.65, 1.0, vAge);
        vec3 c = uColors[k];
        gl_FragColor = vec4(c * (k == 5 ? 0.6 : 2.0), a * fade * (k == 5 ? 0.5 : 1.0));
        ${Y}
      }`,transparent:!0,depthWrite:!1,blending:j})}const Ci={uniforms:{tDiffuse:{value:null},uVignette:{value:.9},uAberration:{value:0},uTime:{value:0},uGrain:{value:.014}},vertexShader:"varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",fragmentShader:`
    uniform sampler2D tDiffuse; uniform float uVignette; uniform float uAberration; uniform float uTime; uniform float uGrain; varying vec2 vUv;
    void main() {
      vec2 c = vUv - 0.5; float d = length(c);
      vec2 off = c * uAberration * 0.012;
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      col *= mix(1.0, smoothstep(0.85, 0.25, d), uVignette * 0.55);
      float g = fract(sin(dot(vUv * (uTime + 1.0), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      col += g * uGrain;
      gl_FragColor = vec4(col, 1.0);
    }`},Ei={uniforms:{tDiffuse:{value:null},uTime:{value:0},uSources:{value:Array.from({length:8},()=>new T)},uCount:{value:0},uAspect:{value:1},uStrength:{value:1}},vertexShader:"varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",fragmentShader:`
    uniform sampler2D tDiffuse; uniform float uTime; uniform vec3 uSources[8]; uniform int uCount; uniform float uAspect; uniform float uStrength; varying vec2 vUv;
    void main() {
      vec2 uv = vUv;
      for (int i = 0; i < 8; i++) {
        if (i >= uCount) break;
        vec2 s = uSources[i].xy; float r = uSources[i].z;
        vec2 dv = (vUv - s) * vec2(uAspect, 1.0);
        float d = length(dv);
        float w = smoothstep(r, 0.0, d) * step(s.y, vUv.y + r * 0.4);
        uv += vec2(sin(vUv.y * 90.0 + uTime * 9.0), cos(vUv.x * 70.0 + uTime * 7.0)) * 0.0028 * w * uStrength;
      }
      gl_FragColor = texture2D(tDiffuse, uv);
    }`},Zt=["low","medium","high","ultra"],_t={low:{label:"Low",pixelRatio:.75,shadows:!1,shadowMapSize:512,ssao:!1,bloom:!1,dof:!1,antialias:"none",reflections:!1,particles:600,labels:"selected",lodNear:18,heat:!1,chromatic:!1},medium:{label:"Medium",pixelRatio:1,shadows:!0,shadowMapSize:1024,ssao:!1,bloom:!0,dof:!1,antialias:"fxaa",reflections:!1,particles:1800,labels:"important",lodNear:34,heat:!0,chromatic:!0},high:{label:"High",pixelRatio:1.25,shadows:!0,shadowMapSize:2048,ssao:!0,bloom:!0,dof:!1,antialias:"fxaa",reflections:!0,particles:4e3,labels:"important",lodNear:52,heat:!0,chromatic:!0},ultra:{label:"Ultra",pixelRatio:2,shadows:!0,shadowMapSize:4096,ssao:!0,bloom:!0,dof:!0,antialias:"taa",reflections:!0,particles:8e3,labels:"all",lodNear:80,heat:!0,chromatic:!0}};function Pi(l,e=1){const t=_t[l]||_t.medium;return{level:_t[l]?l:"medium",...t,pixelRatio:Math.min(t.pixelRatio,Math.max(e,.5))}}function Mo({webgl2:l=!0,maxTextureSize:e=4096,cores:t=4,mobile:s=!1,reducedMotion:i=!1}={}){return!l||s||t<=2||e<4096?"low":i||t<=4?"medium":"high"}function Ai({minFps:l=30,holdSeconds:e=2,windowSize:t=90}={}){return{minFps:l,holdSeconds:e,windowSize:t,frames:[],lowFor:0,cooldown:0,downgrades:0}}function zi(l,e,t,s=!0){const i=l.frames.concat([Math.max(.1,t)]).slice(-l.windowSize),a=1e3/(i.reduce((p,u)=>p+u,0)/i.length),n=t/1e3,r=Math.max(0,l.cooldown-n);let h=i.length>=Math.min(30,l.windowSize)&&a<l.minFps?l.lowFor+n:0,c=null,d=l.downgrades;const f=Zt.indexOf(e);return s&&r===0&&h>=l.holdSeconds&&f>0?(c=Zt[f-1],h=0,d+=1,{next:{...l,frames:[],lowFor:h,cooldown:3,downgrades:d},change:c,fps:a}):{next:{...l,frames:i,lowFor:h,cooldown:r,downgrades:d},change:c,fps:a}}function Ri(l){if(!l.length)return{fps:0,avgMs:0,minFps:0,p95Ms:0};const e=[...l].sort((i,o)=>i-o),t=l.reduce((i,o)=>i+o,0)/l.length,s=e[Math.min(e.length-1,Math.floor(e.length*.95))];return{fps:1e3/t,avgMs:t,minFps:1e3/e[e.length-1],p95Ms:s}}const Re=1/60,Ui=["lit","wireframe","normals","depth","shadow-map","ambient-only","diffuse-only","specular-only","lod"];function _o(){var l;try{const t=document.createElement("canvas").getContext("webgl2");if(!t)return{webgl2:!1};const s={webgl2:!0,maxTextureSize:t.getParameter(t.MAX_TEXTURE_SIZE),renderer:""},i=t.getExtension("WEBGL_debug_renderer_info");return i&&(s.renderer=String(t.getParameter(i.UNMASKED_RENDERER_WEBGL)||"")),(l=t.getExtension("WEBGL_lose_context"))==null||l.loseContext(),s}catch{return{webgl2:!1}}}class Li{constructor(){this.items=new Set}track(e){if(!e)return e;if(Array.isArray(e))return e.forEach(t=>this.track(t)),e;if((e.dispose||e instanceof Fe)&&this.items.add(e),e instanceof Fe&&(e.geometry&&this.track(e.geometry),e.material&&this.track(e.material)),e instanceof Bs){for(const t of Object.values(e))t instanceof It&&this.track(t);if(e.uniforms)for(const t of Object.values(e.uniforms))t&&t.value instanceof It&&this.track(t.value)}return e}untrack(e){this.items.delete(e)}dispose(){for(const e of this.items)e instanceof Fe?e.removeFromParent():typeof e.dispose=="function"&&e.dispose();this.items.clear()}get size(){return this.items.size}}class So{constructor(e,{quality:t="medium",reducedMotion:s=!1,colors:i}={}){this.container=e,this.reducedMotion=s,this.colors=i,this.resources=new Li,this.systems=[],this.listeners=new Map,this.time=0,this.accumulator=0,this.frameTimes=[],this.autoQuality=Ai(),this.autoQualityEnabled=!0,this.debugView="lit",this.postEnabled=!0,this.paused=!1,this.aberrationPulse=0,this.heatSources=[],this.lastFrame=performance.now(),this.disposed=!1;const o=new Ls({antialias:!1,powerPreference:"high-performance",preserveDrawingBuffer:!1,stencil:!1});o.outputColorSpace=cs,o.toneMapping=rs,o.toneMappingExposure=1.05,o.shadowMap.enabled=!0,o.shadowMap.type=Fs,o.domElement.className="rng-canvas";try{const a=o.getContext(),n=a.getExtension("WEBGL_debug_renderer_info");this.rendererName=String(a.getParameter(n?n.UNMASKED_RENDERER_WEBGL:a.RENDERER)||"")}catch{this.rendererName=""}this.softwareRenderer=/swiftshader|llvmpipe|software|softpipe/i.test(this.rendererName),o.domElement.setAttribute("aria-label","Interactive 3D cyber range"),o.domElement.setAttribute("role","img"),o.domElement.tabIndex=0,e.appendChild(o.domElement),this.renderer=o,this.gl=o.getContext(),this.labels=new xi,this.labels.domElement.className="rng-labels",e.appendChild(this.labels.domElement),this.scene=new kt,this.scene.name="range-root",this.camera=new Is(50,1,.1,2e3),this.camera.position.set(30,34,46),this.camera.name="main-camera",this._onContextLost=a=>{a.preventDefault(),this.emit("contextlost")},o.domElement.addEventListener("webglcontextlost",this._onContextLost),this.composer=null,this.setQuality(t),this._resize=new ResizeObserver(()=>this.resize()),this._resize.observe(e),this.resize(),this._loop=this._loop.bind(this),this.raf=requestAnimationFrame(this._loop)}on(e,t){return this.listeners.has(e)||this.listeners.set(e,new Set),this.listeners.get(e).add(t),()=>{var s;return(s=this.listeners.get(e))==null?void 0:s.delete(t)}}emit(e,t){for(const s of this.listeners.get(e)||[])s(t)}addSystem(e){return this.systems.push(e),e}removeSystem(e){this.systems=this.systems.filter(t=>t!==e)}setQuality(e){this.quality=Pi(e,window.devicePixelRatio||1);const t=this.renderer;t.setPixelRatio(this.quality.pixelRatio),t.shadowMap.enabled=this.quality.shadows,this.scene.traverse(s=>{var i;(s.isDirectionalLight||s.isSpotLight)&&(s.castShadow=this.quality.shadows,s.shadow&&(s.shadow.mapSize.set(this.quality.shadowMapSize,this.quality.shadowMapSize),(i=s.shadow.map)==null||i.dispose(),s.shadow.map=null)),s.material&&(Array.isArray(s.material)?s.material:[s.material]).forEach(a=>{a.needsUpdate=!0})}),this._buildComposer(),this.emit("quality",this.quality)}_buildComposer(){var o;(o=this.composer)==null||o.dispose();const e=this._size||{w:1,h:1},t=new ni(this.renderer,new q(e.w,e.h,{type:Q,samples:0})),s=this.quality;if(this.passes={},s.antialias==="taa"&&!this.reducedMotion){const a=new pi(this.scene,this.camera,0,0);a.sampleLevel=2,a.unbiased=!0,this.passes.render=a}else this.passes.render=new ri(this.scene,this.camera);if(t.addPass(this.passes.render),s.ssao){const a=new ae(this.scene,this.camera,e.w,e.h,12);a.kernelRadius=.9,a.minDistance=.002,a.maxDistance=.06,this.passes.ssao=a,t.addPass(a)}if(s.bloom){const a=new be(new B(e.w,e.h),.85,.55,.62);this.passes.bloom=a,t.addPass(a)}if(s.heat){const a=new Mt(Ei);this.passes.heat=a,t.addPass(a)}if(s.dof&&!this.reducedMotion){const a=new ui(this.scene,this.camera,{focus:60,aperture:12e-5,maxblur:.006});this.passes.dof=a,t.addPass(a)}const i=new Mt(Ci);if(this.passes.finish=i,t.addPass(i),t.addPass(new di),s.antialias==="fxaa"||s.antialias==="taa"){const a=new Mt(gi);this.passes.fxaa=a,t.addPass(a)}this.composer=t,this._size&&this.resize()}resize(){var s,i;const e=Math.max(1,this.container.clientWidth),t=Math.max(1,this.container.clientHeight);if(this._size={w:e,h:t},this.renderer.setSize(e,t,!1),this.renderer.domElement.style.width=`${e}px`,this.renderer.domElement.style.height=`${t}px`,this.labels.setSize(e,t),this.camera.aspect=e/t,this._applyViewShift(),this.composer){this.composer.setPixelRatio(this.renderer.getPixelRatio()),this.composer.setSize(e,t);const o=this.renderer.getPixelRatio();(s=this.passes)!=null&&s.fxaa&&this.passes.fxaa.material.uniforms.resolution.value.set(1/(e*o),1/(t*o)),(i=this.passes)!=null&&i.heat&&(this.passes.heat.uniforms.uAspect.value=e/t)}this.emit("resize",{w:e,h:t})}setInsets({left:e=0,right:t=0}={}){this.insets={left:e,right:t},this._applyViewShift()}freeAspect(){var i,o;const{w:e,h:t}=this._size||{w:1,h:1};return Math.max(160,e-(((i=this.insets)==null?void 0:i.left)||0)-(((o=this.insets)==null?void 0:o.right)||0))/Math.max(1,t)}_applyViewShift(){var i,o;const{w:e,h:t}=this._size||{w:1,h:1},s=Math.round(((((i=this.insets)==null?void 0:i.right)||0)-(((o=this.insets)==null?void 0:o.left)||0))/2);s&&e>2*Math.abs(s)?this.camera.setViewOffset(e,t,s,0,e,t):this.camera.clearViewOffset(),this.camera.updateProjectionMatrix()}setDebugView(e){this.debugView=Ui.includes(e)?e:"lit",this.emit("debugview",this.debugView)}pulseAberration(e=1){this.reducedMotion||!this.quality.chromatic||(this.aberrationPulse=Math.max(this.aberrationPulse,e))}_loop(e){if(this.disposed)return;this.raf=requestAnimationFrame(this._loop);const t=Math.min(250,e-this.lastFrame);if(this.lastFrame=e,this.paused||document.hidden)return;this.frameTimes.push(t),this.frameTimes.length>240&&this.frameTimes.shift();const s=zi(this.autoQuality,this.quality.level,t,this.autoQualityEnabled);this.autoQuality=s.next,s.change&&(this.setQuality(s.change),this.emit("autoquality",s.change)),this.accumulator+=t/1e3;let i=0;for(;this.accumulator>=Re&&i<5;){this.time+=Re;for(const a of this.systems)this._safe(a,"fixedUpdate",Re);this.accumulator-=Re,i+=1}i===5&&(this.accumulator=0);const o=this.accumulator/Re;for(const a of this.systems)this._safe(a,"update",t/1e3,o);this.render()}_safe(e,t,s,i){var o;if(!(!e[t]||e.failed))try{e[t](s,this.time,i)}catch(a){e.failed=!0,console.error(`3D system ${((o=e.constructor)==null?void 0:o.name)||"anonymous"} stopped: ${a.message}`,a)}}render(){var a,n,r;const{renderer:e,scene:t,camera:s}=this,i=this.debugView;if(e.info.autoReset=!1,e.info.reset(),(a=this.passes)!=null&&a.finish&&(this.aberrationPulse=Math.max(0,this.aberrationPulse-.03),this.passes.finish.uniforms.uAberration.value=this.aberrationPulse*1.6+(this.quality.chromatic?.15:0),this.passes.finish.uniforms.uTime.value=this.time),(n=this.passes)!=null&&n.heat){const h=this.heatSources.slice(0,8);h.forEach((c,d)=>this.passes.heat.uniforms.uSources.value[d].set(c[0],c[1],c[2])),this.passes.heat.uniforms.uCount.value=h.length,this.passes.heat.uniforms.uTime.value=this.time,this.passes.heat.enabled=h.length>0}i!=="lit"&&i!=="lod"&&i!=="ambient-only"&&i!=="diffuse-only"&&i!=="specular-only"?(t.overrideMaterial=this._overrideFor(i),e.setRenderTarget(null),e.render(t,s),t.overrideMaterial=null,i==="shadow-map"&&this._renderShadowMap()):this.postEnabled&&this.composer?this.composer.render():(e.setRenderTarget(null),e.render(t,s)),this.labels.render(t,s),this.stats={calls:e.info.render.calls,triangles:e.info.render.triangles,points:e.info.render.points,lines:e.info.render.lines,geometries:e.info.memory.geometries,textures:e.info.memory.textures,programs:((r=e.info.programs)==null?void 0:r.length)||0,...Ri(this.frameTimes.slice(-120)),level:this.quality.level,downgrades:this.autoQuality.downgrades}}_overrideFor(e){var t;return this._overrides||(this._overrides={}),this._overrides[e]||(e==="wireframe"?this._overrides[e]=new O({color:((t=this.colors)==null?void 0:t.conduit)||new z(1,1,1),wireframe:!0}):e==="normals"?this._overrides[e]=new is:e==="depth"||e==="shadow-map"?this._overrides[e]=new ns({depthPacking:Ns}):this._overrides[e]=null),this._overrides[e]}_renderShadowMap(){var s;const e=this.keyLight;if(!((s=e==null?void 0:e.shadow)!=null&&s.map))return;if(!this._shadowQuad){const i=new U({uniforms:{tDepth:{value:null}},vertexShader:"varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",fragmentShader:`#include <packing>
uniform sampler2D tDepth; varying vec2 vUv; void main() { float d = unpackRGBAToDepth(texture2D(tDepth, vUv)); gl_FragColor = vec4(vec3(d), 1.0); }`,depthTest:!1,depthWrite:!1}),o=new S(new Be(.7,.7),i);o.position.set(.6,-.6,0),o.frustumCulled=!1,this._shadowQuad={scene:new kt,cam:new Os,quad:o,material:i},this._shadowQuad.scene.add(o)}this._shadowQuad.material.uniforms.tDepth.value=e.shadow.map.texture;const t=this.renderer.autoClear;this.renderer.autoClear=!1,this.renderer.render(this._shadowQuad.scene,this._shadowQuad.cam),this.renderer.autoClear=t}screenshot(){return this.render(),new Promise(e=>this.renderer.domElement.toBlob(t=>e(t),"image/png"))}project(e){const t=new T(e[0],e[1],e[2]).project(this.camera),{w:s,h:i}=this._size||{w:1,h:1},o=t.z>-1&&t.z<1;return{x:(t.x*.5+.5)*s,y:(-t.y*.5+.5)*i,visible:o&&Math.abs(t.x)<=1&&Math.abs(t.y)<=1,inFront:o,ndc:[t.x,t.y,t.z]}}dispose(){var e,t,s,i;this.disposed=!0,cancelAnimationFrame(this.raf),this._resize.disconnect();for(const o of this.systems)(e=o.dispose)==null||e.call(o);this.systems=[],this.resources.dispose(),this.scene.traverse(o=>{var n,r;(r=(n=o.geometry)==null?void 0:n.dispose)==null||r.call(n),(o.material?Array.isArray(o.material)?o.material:[o.material]:[]).forEach(h=>{var c;return(c=h.dispose)==null?void 0:c.call(h)})}),Object.values(this._overrides||{}).forEach(o=>{var a;return(a=o==null?void 0:o.dispose)==null?void 0:a.call(o)}),this._shadowQuad&&(this._shadowQuad.quad.geometry.dispose(),this._shadowQuad.material.dispose()),(t=this.composer)==null||t.dispose(),this.renderer.domElement.removeEventListener("webglcontextlost",this._onContextLost),this.renderer.dispose(),(i=(s=this.renderer).forceContextLoss)==null||i.call(s),this.renderer.domElement.remove(),this.labels.domElement.remove(),this.listeners.clear()}}const oe=(l,e)=>[l[0]+e[0],l[1]+e[1],l[2]+e[2]],ge=(l,e)=>[l[0]-e[0],l[1]-e[1],l[2]-e[2]],V=(l,e)=>[l[0]*e,l[1]*e,l[2]*e],Fi=(l,e)=>l[0]*e[0]+l[1]*e[1]+l[2]*e[2],ot=l=>Math.sqrt(Fi(l,l)),Ii=(l,e,t)=>[l[0]+(e[0]-l[0])*t,l[1]+(e[1]-l[1])*t,l[2]+(e[2]-l[2])*t],Ni=l=>{const e=ot(l);return e>1e-12?V(l,1/e):[0,0,0]};function Oi(l,e,t,s,i){const o=1-i,a=o*o*o,n=3*o*o*i,r=3*o*i*i,h=i*i*i;return[0,1,2].map(c=>a*l[c]+n*e[c]+r*t[c]+h*s[c])}function Bi(l,e,t,s,i){const o=i*i,a=o*i,n=(1-3*i+3*o-a)/6,r=(4-6*o+3*a)/6,h=(1+3*i+3*o-3*a)/6,c=a/6;return[0,1,2].map(d=>n*l[d]+r*e[d]+h*t[d]+c*s[d])}function Gi(l,e,t,s,i,o=.5){const a=(g,y,w)=>g+Math.max(Math.pow(ot(ge(w,y)),o),1e-6),r=a(0,l,e),h=a(r,e,t),c=a(h,t,s),d=r+(h-r)*i,f=oe(V(l,(r-d)/(r-0)),V(e,(d-0)/(r-0))),p=oe(V(e,(h-d)/(h-r)),V(t,(d-r)/(h-r))),u=oe(V(t,(c-d)/(c-h)),V(s,(d-h)/(c-h))),m=oe(V(f,(h-d)/(h-0)),V(p,(d-0)/(h-0))),v=oe(V(p,(c-d)/(c-r)),V(u,(d-r)/(c-r)));return oe(V(m,(h-d)/(h-r)),V(v,(d-r)/(h-r)))}function ye(l,{kind:e="catmull",samples:t=24,closed:s=!1}={}){if(!Array.isArray(l)||l.length<2)throw new Error("A path needs at least two points.");const i=l.map(m=>[Number(m[0]),Number(m[1]),Number(m[2])]);let o;if(e==="bezier"){if(i.length!==4)throw new Error("A cubic Bezier path takes exactly four control points.");o=m=>Oi(i[0],i[1],i[2],i[3],m)}else{const m=i.length,v=w=>s?i[(w%m+m)%m]:w<0?oe(i[0],ge(i[0],i[1])):w>=m?oe(i[m-1],ge(i[m-1],i[m-2])):i[w],g=s?m:m-1,y=e==="bspline"?Bi:Gi;o=w=>{const b=Math.min(Math.max(w,0),1)*g,M=Math.min(Math.floor(b),g-1);return y(v(M-1),v(M),v(M+1),v(M+2),b-M)}}const a=e==="bezier"?1:s?i.length:i.length-1,n=Math.max(8,a*t),r=[0];let h=o(0);for(let m=1;m<=n;m+=1){const v=o(m/n);r.push(r[m-1]+ot(ge(v,h))),h=v}const c=r[n],d=m=>{const v=Math.min(Math.max(m,0),1)*c;let g=0,y=n;for(;g<y;){const M=g+y>>1;r[M]<v?g=M+1:y=M}if(g===0)return 0;const w=r[g]-r[g-1],b=w>0?(v-r[g-1])/w:0;return(g-1+b)/n},f=m=>o(d(m));return{kind:e,length:c,point:f,tangent:m=>{const v=1/(n*4),g=o(Math.max(d(m)-v,0)),y=o(Math.min(d(m)+v,1));return Ni(ge(y,g))},sample:m=>Array.from({length:m},(v,g)=>f(m===1?0:g/(m-1))),raw:o,paramAt:d}}function Kt(l,e,t=.25,s=3){const i=ot(ge(e,l)),o=Math.max(.6,i*t),a=[l];for(let n=1;n<s;n+=1){const r=n/s,h=Ii(l,e,r);h[1]+=Math.sin(Math.PI*r)*o,a.push(h)}return a.push(e),a}const Vi=l=>l<.5?4*l*l*l:1-Math.pow(-2*l+2,3)/2,ji=[{id:"orbit",label:"Orbit",short:"Orbit",key:"O",text:"Drag to orbit, right-drag to pan, wheel to zoom."},{id:"fly",label:"Fly-through",short:"Fly",key:"V",text:"WASD to move, Q/E down/up, drag to look, Shift for speed."},{id:"follow",label:"Follow attacker",short:"Follow",key:"G",text:"The camera chases the attacker’s current position."},{id:"tactical",label:"Tactical",short:"Tactical",key:"T",text:"Top-down map view of every district."},{id:"tour",label:"Cinematic tour",short:"Tour",key:"K",text:"A flight path around the city on a Catmull-Rom curve."}];class To{constructor(e,{reducedMotion:t=!1}={}){this.engine=e,this.camera=e.camera,this.dom=e.renderer.domElement,this.reducedMotion=t,this.mode="orbit",this.bounds={center:[0,0,0],radius:40,minX:-40,maxX:40,minZ:-40,maxZ:40},this.transition=null,this.followTarget=null,this.keys=new Set,this.look={yaw:0,pitch:-.3,dragging:!1,x:0,y:0},this.tourT=0,this.controls=new li(this.camera,this.dom),this.controls.enableDamping=!0,this.controls.dampingFactor=.08,this.controls.maxPolarAngle=Math.PI*.49,this.controls.minDistance=4,this.controls.maxDistance=420,this.controls.screenSpacePanning=!1,this._onKeyDown=s=>{this.mode==="fly"&&!Wi(s)&&this.keys.add(s.code)},this._onKeyUp=s=>this.keys.delete(s.code),this._onDown=s=>{this.mode==="fly"&&s.button===0&&(this.look.dragging=!0,this.look.x=s.clientX,this.look.y=s.clientY)},this._onMove=s=>{this.mode!=="fly"||!this.look.dragging||(this.look.yaw-=(s.clientX-this.look.x)*.004,this.look.pitch=Hi(this.look.pitch-(s.clientY-this.look.y)*.004,-1.4,1.2),this.look.x=s.clientX,this.look.y=s.clientY)},this._onUp=()=>{this.look.dragging=!1},window.addEventListener("keydown",this._onKeyDown),window.addEventListener("keyup",this._onKeyUp),this.dom.addEventListener("pointerdown",this._onDown),window.addEventListener("pointermove",this._onMove),window.addEventListener("pointerup",this._onUp)}setBounds(e){this.bounds=e,this._tourPath=null,this.controls.maxDistance=Math.max(120,e.radius*4)}overview(){var v,g;const{center:e,radius:t}=this.bounds,s=Math.max(t,12),i=Math.max(24,(this.bounds.maxX??e[0]+s)-(this.bounds.minX??e[0]-s)),o=Math.max(24,(this.bounds.maxZ??e[2]+s)-(this.bounds.minZ??e[2]-s)),a=new T(.38,.72,.98).normalize(),n=Math.asin(a.y),r=as.degToRad(this.camera.fov/2),h=((g=(v=this.engine).freeAspect)==null?void 0:g.call(v))||this.camera.aspect||1.6,c=Math.atan(Math.tan(r)*h),d=(i/2+10)/Math.tan(c),f=(o/2*Math.sin(n)+6)/Math.tan(r),p=Math.max(d,f,26)*1.06,u=new T(e[0],0,e[2]);return{position:u.clone().addScaledVector(a,p).toArray(),target:u.toArray()}}setMode(e,{instant:t=!1}={}){if(!ji.some(i=>i.id===e))return;const s=this.mode;if(this.mode=e,this.controls.enabled=e==="orbit",e==="orbit"&&s!=="orbit"){const i=new T;this.camera.getWorldDirection(i);const o=this.camera.position.clone().add(i.multiplyScalar(30));o.y=0,this.controls.target.copy(o)}if(e==="fly"){const i=new Nt().setFromQuaternion(this.camera.quaternion,"YXZ");this.look.yaw=i.y,this.look.pitch=i.x}if(e==="tactical"){const{center:i,radius:o}=this.bounds,a=Math.max(o*2.1,40);this.flyTo([i[0],a,i[2]+a*.03],[i[0],0,i[2]],{instant:t})}e==="tour"&&(this.tourT=0),this.engine.emit("cameramode",e)}flyTo(e,t,{duration:s=1.3,instant:i=!1}={}){const o=new T(...e),a=new T(...t),n=new I().lookAt(o,a,new T(0,1,0)),r=new qe().setFromRotationMatrix(n);if(i||this.reducedMotion){this.camera.position.copy(o),this.camera.quaternion.copy(r),this.controls.target.copy(a),this.transition=null;return}this.transition={from:this.camera.position.clone(),fromQ:this.camera.quaternion.clone(),to:o,toQ:r,target:a,t:0,duration:s}}focus(e,t=14){const s=new T(...e),i=this.camera.position.clone().sub(s).setY(0);i.lengthSq()<1e-6&&i.set(0,0,1),i.normalize().multiplyScalar(t);const o=s.clone().add(i).setY(s.y+t*.7);this.mode!=="orbit"&&this.mode!=="tactical"&&this.setMode("orbit"),this.flyTo(o.toArray(),e)}_tour(){if(!this._tourPath){const{center:e,radius:t}=this.bounds,s=Math.max(t,16),i=[];for(let o=0;o<8;o+=1){const a=o/8*Math.PI*2,n=(o%2?.35:.75)*s+6,r=s*(o%2?.75:1.2);i.push([e[0]+Math.cos(a)*r,n,e[2]+Math.sin(a)*r])}this._tourPath=ye(i,{kind:"catmull",closed:!0})}return this._tourPath}update(e){const t=this.camera;if(this.transition){const s=this.transition;s.t=Math.min(1,s.t+e/s.duration);const i=Vi(s.t);t.position.lerpVectors(s.from,s.to,i),t.quaternion.slerpQuaternions(s.fromQ,s.toQ,i),s.t>=1&&(this.transition=null,this.controls.target.copy(s.target));return}if(this.mode==="orbit")this.controls.update();else if(this.mode==="fly"){const s=(this.keys.has("ShiftLeft")||this.keys.has("ShiftRight")?40:14)*e,i=new qe().setFromEuler(new Nt(this.look.pitch,this.look.yaw,0,"YXZ"));t.quaternion.slerp(i,1-Math.pow(1e-4,e));const o=new T(0,0,-1).applyQuaternion(t.quaternion),a=new T(1,0,0).applyQuaternion(t.quaternion);this.keys.has("KeyW")&&t.position.addScaledVector(o,s),this.keys.has("KeyS")&&t.position.addScaledVector(o,-s),this.keys.has("KeyA")&&t.position.addScaledVector(a,-s),this.keys.has("KeyD")&&t.position.addScaledVector(a,s),this.keys.has("KeyE")&&(t.position.y+=s),this.keys.has("KeyQ")&&(t.position.y=Math.max(.8,t.position.y-s))}else if(this.mode==="follow"){const s=this.followTarget||this.bounds.center,i=new T(s[0]+9,s[1]+9,s[2]+13);t.position.lerp(i,1-Math.pow(.02,e));const o=new I().lookAt(t.position,new T(s[0],s[1]+.8,s[2]),new T(0,1,0));t.quaternion.slerp(new qe().setFromRotationMatrix(o),1-Math.pow(.01,e))}else if(this.mode==="tour"){const s=this._tour();this.tourT=(this.tourT+e*(this.reducedMotion?0:.018))%1;const i=s.point(this.tourT);t.position.set(i[0],i[1],i[2]);const o=this.bounds.center,a=new I().lookAt(t.position,new T(o[0],1.5,o[2]),new T(0,1,0));t.quaternion.slerp(new qe().setFromRotationMatrix(a),1-Math.pow(.05,e))}}dispose(){this.controls.dispose(),window.removeEventListener("keydown",this._onKeyDown),window.removeEventListener("keyup",this._onKeyUp),this.dom.removeEventListener("pointerdown",this._onDown),window.removeEventListener("pointermove",this._onMove),window.removeEventListener("pointerup",this._onUp)}}function Hi(l,e,t){return Math.min(t,Math.max(e,l))}function Wi(l){const e=l.target;return e&&(e.tagName==="INPUT"||e.tagName==="TEXTAREA"||e.tagName==="SELECT"||e.isContentEditable)}class Do{constructor(e,{resolve:t,onHover:s,onPick:i,onBox:o,onContext:a,onDouble:n,setNavigation:r,near:h,nearRadius:c=14}){this.engine=e,this.dom=e.renderer.domElement,this.raycaster=new Gs,this.raycaster.params.Line={threshold:.4},this.pointer=new B,this.targets=[],this.resolve=t,this.onHover=s,this.onPick=i,this.onBox=o,this.onContext=a,this.onDouble=n,this.setNavigation=r,this.near=h,this.nearRadius=c,this.down=null,this.hovered=null,this.boxEl=document.createElement("div"),this.boxEl.className="rng-box-select",this.boxEl.hidden=!0,e.container.appendChild(this.boxEl),this._move=this._move.bind(this),this._down=this._down.bind(this),this._up=this._up.bind(this),this._context=this._context.bind(this),this._dbl=this._dbl.bind(this),this.dom.addEventListener("pointermove",this._move),this.dom.addEventListener("pointerdown",this._down),window.addEventListener("pointerup",this._up),this.dom.addEventListener("contextmenu",this._context),this.dom.addEventListener("dblclick",this._dbl),this.lastMove=0}setTargets(e){this.targets=e.filter(Boolean)}_ndc(e){const t=this.dom.getBoundingClientRect();return this.pointer.set((e.clientX-t.left)/t.width*2-1,-((e.clientY-t.top)/t.height)*2+1),{x:e.clientX-t.left,y:e.clientY-t.top}}pickAt(e){const t=this._ndc(e);this.raycaster.setFromCamera(this.pointer,this.engine.camera);const s=this.raycaster.intersectObjects(this.targets,!1);let i=null;for(const a of s){const n=this.resolve(a);if(!n)continue;const r={...n,point:a.point.toArray(),distance:a.distance};if(n.kind==="host"||n.kind==="infra"||n.kind==="event")return r;i||(i=r)}const o=this.near?$i(this.near(),t,this.nearRadius):null;return o?{kind:o.kind||"host",id:o.id,point:o.point||null,distance:o.d}:i}_move(e){var o;if(this.down&&e.shiftKey){const a=this._ndc(e),n=Math.min(a.x,this.down.x),r=Math.min(a.y,this.down.y);Object.assign(this.boxEl.style,{left:`${n}px`,top:`${r}px`,width:`${Math.abs(a.x-this.down.x)}px`,height:`${Math.abs(a.y-this.down.y)}px`}),this.boxEl.hidden=!1;return}const t=performance.now();if(t-this.lastMove<30)return;this.lastMove=t;const s=this.pickAt(e),i=s?`${s.kind}:${s.id}`:null;i!==this.hovered&&(this.hovered=i,this.dom.style.cursor=s?"pointer":"",(o=this.onHover)==null||o.call(this,s,e))}_down(e){var s;if(e.button!==0)return;const t=this._ndc(e);this.down={...t,shift:e.shiftKey,t:performance.now()},e.shiftKey&&((s=this.setNavigation)==null||s.call(this,!1))}_up(e){var o,a,n;const t=this.down;if(this.down=null,!t)return;t.shift&&((o=this.setNavigation)==null||o.call(this,!0));const s=this.dom.getBoundingClientRect(),i={x:e.clientX-s.left,y:e.clientY-s.top};if(t.shift&&!this.boxEl.hidden){this.boxEl.hidden=!0,(a=this.onBox)==null||a.call(this,{x0:Math.min(i.x,t.x),y0:Math.min(i.y,t.y),x1:Math.max(i.x,t.x),y1:Math.max(i.y,t.y)});return}this.boxEl.hidden=!0,!(Math.hypot(i.x-t.x,i.y-t.y)>5||e.target!==this.dom)&&((n=this.onPick)==null||n.call(this,this.pickAt(e),e))}_context(e){var t;e.preventDefault(),(t=this.onContext)==null||t.call(this,this.pickAt(e),e)}_dbl(e){var t;(t=this.onDouble)==null||t.call(this,this.pickAt(e),e)}dispose(){this.dom.removeEventListener("pointermove",this._move),this.dom.removeEventListener("pointerdown",this._down),window.removeEventListener("pointerup",this._up),this.dom.removeEventListener("contextmenu",this._context),this.dom.removeEventListener("dblclick",this._dbl),this.boxEl.remove()}}function ko(l,e){return l.filter(t=>t.visible!==!1&&t.x>=e.x0&&t.x<=e.x1&&t.y>=e.y0&&t.y<=e.y1).map(t=>t.id)}function $i(l,e,t){let s=null;for(const i of l||[]){if(!i||i.visible===!1)continue;const o=Math.hypot(i.x-e.x,i.y-e.y);o<=t&&(!s||o<s.d)&&(s={...i,d:o})}return s}const qi={happened:"--range-happened",predicted:"--range-predicted",defended:"--range-defended",shadow:"--range-shadow",detected:"--range-detected",encrypted:"--range-encrypted",skyTop:"--range-sky-top",skyHorizon:"--range-sky-horizon",ground:"--range-ground",grid:"--range-grid",conduit:"--range-conduit",hostBody:"--range-host-body",hostTrim:"--range-host-trim",label:"--range-label",muted:"--text-muted",zone_campus:"--range-zone-campus",zone_dmz:"--range-zone-dmz",zone_servers:"--range-zone-servers",zone_datacenter:"--range-zone-datacenter",zone_iot:"--range-zone-iot",zone_core:"--range-zone-core",zone_edge:"--range-zone-edge"};function Qi(l=document.documentElement){const e=document.createElement("span");e.setAttribute("aria-hidden","true"),e.style.position="absolute",e.style.visibility="hidden",l.append(e);try{const t={};for(const[s,i]of Object.entries(qi)){e.style.color="",e.style.color=`var(${i})`;const o=getComputedStyle(e).color;if(!o)throw new Error(`Design token ${i} is missing.`);t[s]=o}return t}finally{e.remove()}}function Zi(l){const e=String(l).match(/-?[\d.]+/g);if(!e||e.length<3)throw new Error(`Cannot read colour ${l}`);const[t,s,i]=e.slice(0,3).map(Number),o=t>1||s>1||i>1||!String(l).includes("srgb")?255:1;return new z().setRGB(t/o,s/o,i/o,cs)}function Ki(l,e=!1){const t={light:e};for(const[s,i]of Object.entries(l))t[s]=Zi(i);return t}function Co(){const l=document.documentElement.getAttribute("data-theme")==="light";return Ki(Qi(),l)}class at extends S{constructor(e,t={}){super(e),this.isReflector=!0,this.type="Reflector",this.forceUpdate=!1,this._reflectionCameras=new WeakMap;const s=this,i=t.color!==void 0?new z(t.color):new z(8355711),o=t.textureWidth||512,a=t.textureHeight||512,n=t.clipBias||0,r=t.shader||at.ReflectorShader,h=t.multisample!==void 0?t.multisample:4,c=new Vs,d=new T,f=new T,p=new T,u=new I,m=new T(0,0,-1),v=new Ot,g=new T,y=new T,w=new Ot,b=new I,M=new q(o,a,{samples:h,type:Q}),E=new U({name:r.name!==void 0?r.name:"unspecified",uniforms:$.clone(r.uniforms),fragmentShader:r.fragmentShader,vertexShader:r.vertexShader});E.uniforms.tDiffuse.value=M.texture,E.uniforms.color.value=i,E.uniforms.textureMatrix.value=b,this.material=E,this.onBeforeRender=function(k,P,C){const _=this.getReflectionCamera(C);if(f.setFromMatrixPosition(s.matrixWorld),p.setFromMatrixPosition(C.matrixWorld),u.extractRotation(s.matrixWorld),d.set(0,0,1),d.applyMatrix4(u),g.subVectors(f,p),g.dot(d)>0===!0&&this.forceUpdate===!1)return;g.reflect(d).negate(),g.add(f),u.extractRotation(C.matrixWorld),m.set(0,0,-1),m.applyMatrix4(u),m.add(p),y.subVectors(f,m),y.reflect(d).negate(),y.add(f),_.position.copy(g),_.up.set(0,1,0),_.up.applyMatrix4(u),_.up.reflect(d),_.lookAt(y),_.far=C.far,_.updateMatrixWorld(),_.projectionMatrix.copy(C.projectionMatrix),b.set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1),b.multiply(_.projectionMatrix),b.multiply(_.matrixWorldInverse),b.multiply(s.matrixWorld),c.setFromNormalAndCoplanarPoint(d,f),c.applyMatrix4(_.matrixWorldInverse),v.set(c.normal.x,c.normal.y,c.normal.z,c.constant);const D=_.projectionMatrix;_.isOrthographicCamera?(w.x=(Math.sign(v.x)+D.elements[8])/D.elements[0],w.y=(Math.sign(v.y)+D.elements[9])/D.elements[5],w.z=-C.far,w.w=1):(w.x=(Math.sign(v.x)+D.elements[8])/D.elements[0],w.y=(Math.sign(v.y)+D.elements[9])/D.elements[5],w.z=-1,w.w=(1+D.elements[10])/D.elements[14]),v.multiplyScalar(2/v.dot(w)),D.elements[2]=v.x,D.elements[6]=v.y,_.isOrthographicCamera?(D.elements[10]=v.z-n,D.elements[14]=v.w-1):(D.elements[10]=v.z+1-n,D.elements[14]=v.w),s.visible=!1;const G=k.getRenderTarget(),ne=k.xr.enabled,re=k.shadowMap.autoUpdate;k.xr.enabled=!1,k.shadowMap.autoUpdate=!1,k.setRenderTarget(M),k.state.buffers.depth.setMask(!0),k.autoClear===!1&&k.clear(),k.render(P,_),k.xr.enabled=ne,k.shadowMap.autoUpdate=re,k.setRenderTarget(G);const J=C.viewport;J!==void 0&&k.state.viewport(J),s.visible=!0,this.forceUpdate=!1},this.getRenderTarget=function(){return M},this.dispose=function(){M.dispose(),s.material.dispose()},this.getReflectionCamera=function(k){let P=this._reflectionCameras.get(k);return P===void 0&&(P=k.clone(),this._reflectionCameras.set(k,P)),P}}}at.ReflectorShader={name:"ReflectorShader",uniforms:{color:{value:null},tDiffuse:{value:null},textureMatrix:{value:null}},vertexShader:`
		uniform mat4 textureMatrix;
		varying vec4 vUv;

		#include <common>
		#include <logdepthbuf_pars_vertex>

		void main() {

			vUv = textureMatrix * vec4( position, 1.0 );

			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

			#include <logdepthbuf_vertex>

		}`,fragmentShader:`
		uniform vec3 color;
		uniform sampler2D tDiffuse;
		varying vec4 vUv;

		#include <logdepthbuf_pars_fragment>

		float blendOverlay( float base, float blend ) {

			return( base < 0.5 ? ( 2.0 * base * blend ) : ( 1.0 - 2.0 * ( 1.0 - base ) * ( 1.0 - blend ) ) );

		}

		vec3 blendOverlay( vec3 base, vec3 blend ) {

			return vec3( blendOverlay( base.r, blend.r ), blendOverlay( base.g, blend.g ), blendOverlay( base.b, blend.b ) );

		}

		void main() {

			#include <logdepthbuf_fragment>

			vec4 base = texture2DProj( tDiffuse, vUv );
			gl_FragColor = vec4( blendOverlay( base.rgb, color ), 1.0 );

			#include <tonemapping_fragment>
			#include <colorspace_fragment>

		}`};class Xi extends kt{constructor(){super(),this.name="RoomEnvironment",this.position.y=-3.5;const e=new it;e.deleteAttribute("uv");const t=new H({side:ls}),s=new H,i=new hs(16777215,900,28,2);i.position.set(.418,16.199,.3),this.add(i);const o=new S(e,t);o.position.set(-.757,13.219,.717),o.scale.set(31.713,28.305,28.591),this.add(o);const a=new Je(e,s,6),n=new Fe;n.position.set(-10.906,2.009,1.846),n.rotation.set(0,-.195,0),n.scale.set(2.328,7.905,4.651),n.updateMatrix(),a.setMatrixAt(0,n.matrix),n.position.set(-5.607,-.754,-.758),n.rotation.set(0,.994,0),n.scale.set(1.97,1.534,3.955),n.updateMatrix(),a.setMatrixAt(1,n.matrix),n.position.set(6.167,.857,7.803),n.rotation.set(0,.561,0),n.scale.set(3.927,6.285,3.687),n.updateMatrix(),a.setMatrixAt(2,n.matrix),n.position.set(-2.017,.018,6.124),n.rotation.set(0,.333,0),n.scale.set(2.002,4.566,2.064),n.updateMatrix(),a.setMatrixAt(3,n.matrix),n.position.set(2.291,-.756,-2.621),n.rotation.set(0,-.286,0),n.scale.set(1.546,1.552,1.496),n.updateMatrix(),a.setMatrixAt(4,n.matrix),n.position.set(-2.193,-.369,-5.547),n.rotation.set(0,.516,0),n.scale.set(3.875,3.487,2.986),n.updateMatrix(),a.setMatrixAt(5,n.matrix),this.add(a);const r=new S(e,pe(50));r.position.set(-16.116,14.37,8.208),r.scale.set(.1,2.428,2.739),this.add(r);const h=new S(e,pe(50));h.position.set(-16.109,18.021,-8.207),h.scale.set(.1,2.425,2.751),this.add(h);const c=new S(e,pe(17));c.position.set(14.904,12.198,-1.832),c.scale.set(.15,4.265,6.331),this.add(c);const d=new S(e,pe(43));d.position.set(-.462,8.89,14.52),d.scale.set(4.38,5.441,.088),this.add(d);const f=new S(e,pe(20));f.position.set(3.235,11.486,-12.541),f.scale.set(2.5,2,.1),this.add(f);const p=new S(e,pe(100));p.position.set(0,20,0),p.scale.set(1,.1,1),this.add(p)}dispose(){const e=new Set;this.traverse(t=>{t.isMesh&&(e.add(t.geometry),e.add(t.material))});for(const t of e)t.dispose()}}function pe(l){return new js({color:0,emissive:16777215,emissiveIntensity:l})}const W={spark:0,lock:1,shard:2,exfil:3,shield:4,mote:5};class Yi{constructor(e,t=4e3,s=1){this.capacity=t,this.cursor=0,this.time=0;const i=new we;this.position=new F(new Float32Array(t*3),3),this.velocity=new F(new Float32Array(t*3),3),this.birth=new F(new Float32Array(t).fill(-1e3),1),this.life=new F(new Float32Array(t),1),this.size=new F(new Float32Array(t),1),this.kind=new F(new Float32Array(t),1);for(const o of[this.position,this.velocity,this.birth,this.life,this.size,this.kind])o.setUsage(Hs);i.setAttribute("position",this.position),i.setAttribute("aVel",this.velocity),i.setAttribute("aBirth",this.birth),i.setAttribute("aLife",this.life),i.setAttribute("aSize",this.size),i.setAttribute("aKind",this.kind),i.boundingSphere=new us(new T,1e5),this.material=ki(e,s),this.points=new Ws(i,this.material),this.points.frustumCulled=!1,this.points.renderOrder=5,this.points.name="gpu-particles",this.dirty=null,this.emitted=0}setColors(e){[e.happened,e.encrypted,e.happened,e.happened,e.defended,e.conduit].forEach((s,i)=>this.material.uniforms.uColors.value[i].copy(s))}_mark(e){this.dirty?(this.dirty.min=Math.min(this.dirty.min,e),this.dirty.max=Math.max(this.dirty.max,e)):this.dirty={min:e,max:e}}emitOne(e,t,{life:s=1,size:i=.3,kind:o=0,delay:a=0}={}){const n=this.cursor;this.cursor=(this.cursor+1)%this.capacity,this.position.array.set(e,n*3),this.velocity.array.set(t,n*3),this.birth.array[n]=this.time+a,this.life.array[n]=s,this.size.array[n]=i,this.kind.array[n]=o,this._mark(n),this.cursor===0&&(this._wrapped=!0),this.emitted+=1}burst(e,{count:t=40,speed:s=4,life:i=.9,size:o=.25,kind:a=W.spark,up:n=.6,rng:r=Math.random}={}){for(let h=0;h<t;h+=1){const c=r()*2-1,d=r()*Math.PI*2,f=Math.sqrt(1-c*c),p=s*(.4+r()*.6);this.emitOne(e,[f*Math.cos(d)*p,(Math.abs(c)+n)*p,f*Math.sin(d)*p],{life:i*(.6+r()*.6),size:o*(.6+r()*.8),kind:a})}}stream(e,{count:t=30,duration:s=1.6,life:i=.5,size:o=.28,kind:a=W.exfil,jitter:n=.15,rng:r=Math.random}={}){if(!(!e||e.length<2))for(let h=0;h<t;h+=1){const c=h/t,d=Math.min(e.length-2,Math.floor(c*(e.length-1))),f=e[d],p=e[d+1],u=[(p[0]-f[0])*2,(p[1]-f[1])*2,(p[2]-f[2])*2],m=[f[0]+(r()-.5)*n,f[1]+(r()-.5)*n,f[2]+(r()-.5)*n];this.emitOne(m,u,{life:i,size:o,kind:a,delay:c*s})}}ambient(e,t=300,s=Math.random){for(let i=0;i<t;i+=1){const o=[e.minX+s()*(e.maxX-e.minX),1+s()*14,e.minZ+s()*(e.maxZ-e.minZ)];this.emitOne(o,[(s()-.5)*.2,(s()-.3)*.15,(s()-.5)*.2],{life:1e6,size:.12+s()*.12,kind:W.mote})}}update(e){if(this.time+=e,this.material.uniforms.uTime.value=this.time,this.dirty){const{min:t,max:s}=this.dirty;for(const[i,o]of[[this.position,3],[this.velocity,3],[this.birth,1],[this.life,1],[this.size,1],[this.kind,1]])i.clearUpdateRanges(),i.addUpdateRange(t*o,(s-t+1)*o),i.needsUpdate=!0;this.dirty=null}}alive(){let e=0;for(let t=0;t<this.capacity;t+=1){const s=this.time-this.birth.array[t];s>=0&&s<=this.life.array[t]&&(e+=1)}return e}dispose(){this.points.geometry.dispose(),this.material.dispose()}}const Xt=["core","campus","dmz","servers","datacenter","iot"],Ji={datacenter:-90,servers:-150,iot:-30,campus:150,dmz:30},tt=3.4,Ne=2.4,eo=.62;function to(l,e=tt){const t=Math.max(1,Math.ceil(Math.sqrt(l*1.4))),s=Math.max(1,Math.ceil(l/t));return{cols:t,rows:s,width:t*e+2.6,depth:s*e+2.6}}function so(l,e=4){const t=Math.min(e,Math.max(1,l)),s=Math.max(1,Math.ceil(l/e));return{cols:t,rows:s,width:t*Ne*1.6+3,depth:s*Ne*2+3}}function io(l){const e=new Map,t=[];for(const i of l)i.rack&&!i.decoy?(e.has(i.rack)||e.set(i.rack,[]),e.get(i.rack).push(i)):t.push(i);return{racks:[...e.entries()].sort((i,o)=>i[0].localeCompare(o[0])).map(([i,o])=>({id:i,hosts:o.sort((a,n)=>(a.slot??0)-(n.slot??0))})),free:t.sort((i,o)=>+!!i.decoy-+!!o.decoy||i.id.localeCompare(o.id))}}function oo(l){if(!l||!Array.isArray(l.hosts))throw new Error("computeLayout needs a generated network.");const e=Object.fromEntries((l.zones||[]).map(u=>[u.id,u])),t=new Map;for(const u of l.hosts)t.has(u.zone)||t.set(u.zone,[]),t.get(u.zone).push(u);const s={};for(const[u,m]of t){const{racks:v,free:g}=io(m),y=to(g.length),w=v.length?so(v.length):{width:0,depth:0,cols:0,rows:0};s[u]={racks:v,free:g,freeFp:y,rackFp:w,width:Math.max(y.width,w.width,8),depth:(g.length?y.depth:0)+(v.length?w.depth:0)+(g.length&&v.length?1:0)+1},s[u].depth=Math.max(s[u].depth,8)}const i=s.core||{width:8,depth:8},o=Math.hypot(i.width,i.depth)/2,a=[],n={},r=(u,m,v)=>{var w;const g=s[u];a.push({id:u,name:((w=e[u])==null?void 0:w.name)||u,center:[m,v],size:[g.width,g.depth],hostCount:(t.get(u)||[]).length});let y=v-g.depth/2+1.8;if(g.free.length){const{cols:b}=g.freeFp;g.free.forEach((M,E)=>{const k=E%b,P=Math.floor(E/b),C=m-(b-1)*tt/2+k*tt,_=y+P*tt+.4;n[M.id]={id:M.id,kind:"host",zone:u,position:[C,0,_],rack:null,slot:null}}),y+=g.freeFp.depth}if(g.racks.length){const{cols:b}=g.rackFp;g.racks.forEach((M,E)=>{const k=E%b,P=Math.floor(E/b),C=m-(b-1)*Ne*1.6/2+k*Ne*1.6,_=y+P*Ne*2+.6;M.hosts.forEach((A,D)=>{n[A.id]={id:A.id,kind:"host",zone:u,position:[C,.35+D*eo,_],rack:M.id,slot:D,rackBase:[C,0,_]}})})}};t.has("core")&&r("core",0,0);for(const u of Xt.slice(1)){if(!t.has(u))continue;const m=s[u],v=o+Math.hypot(m.width,m.depth)/2+7,g=Ji[u]*Math.PI/180;r(u,Ue(Math.cos(g)*v),Ue(Math.sin(g)*v))}const h=[...t.keys()].filter(u=>!Xt.includes(u)).sort();h.forEach((u,m)=>{const v=2*Math.PI*(m+.5)/Math.max(h.length,1),g=s[u],y=o*2+Math.hypot(g.width,g.depth)+16;r(u,Ue(Math.cos(v)*y),Ue(Math.sin(v)*y))});const c=Object.fromEntries(a.map(u=>[u.id,u]));for(const u of l.infra||[]){let m;if(u.type==="switch"&&c[u.zone]){const v=c[u.zone],g=ao([-v.center[0],-v.center[1]]),y=u.zone==="core"?[v.center[0],v.center[1]+v.size[1]/2+1.2]:[v.center[0]+g[0]*(Math.min(v.size[0],v.size[1])/2+1.4),v.center[1]+g[1]*(Math.min(v.size[0],v.size[1])/2+1.4)];m=[y[0],0,y[1]]}else if(u.id==="core-rtr"||u.type==="router"&&!n["core-rtr"]){const v=c.core;m=v?[v.center[0]+v.size[0]/2+3.2,0,v.center[1]+v.size[1]/2+3.2]:[0,0,0]}else if(u.id==="dc-fw"){const v=c.datacenter||c.servers;m=v?[v.center[0]*.55,0,v.center[1]*.55+2]:[0,0,-12]}else if(u.id==="edge-fw"){const v=c.dmz;m=v?[v.center[0]+v.size[0]/2+5,0,v.center[1]-1]:[20,0,0]}else if(u.type==="internet"){const v=c.dmz;m=v?[v.center[0]+v.size[0]/2+18,4.5,v.center[1]-6]:[40,4.5,0]}else m=[0,0,0];n[u.id]={id:u.id,kind:"infra",zone:u.zone,type:u.type,position:m.map(Ue)}}const d=Object.values(n).map(u=>u.position[0]).concat(a.flatMap(u=>[u.center[0]-u.size[0]/2,u.center[0]+u.size[0]/2])),f=Object.values(n).map(u=>u.position[2]).concat(a.flatMap(u=>[u.center[1]-u.size[1]/2,u.center[1]+u.size[1]/2])),p={minX:Math.min(...d),maxX:Math.max(...d),minZ:Math.min(...f),maxZ:Math.max(...f)};return p.center=[(p.minX+p.maxX)/2,0,(p.minZ+p.maxZ)/2],p.radius=Math.hypot(p.maxX-p.minX,p.maxZ-p.minZ)/2,{districts:a,nodes:n,bounds:p}}function ao(l){const e=Math.hypot(l[0],l[1]);return e>1e-9?[l[0]/e,l[1]/e]:[0,1]}function Ue(l){return Math.round(l*1e3)/1e3}function no(l,e=!1){const t=l[0].index!==null,s=new Set(Object.keys(l[0].attributes)),i=new Set(Object.keys(l[0].morphAttributes)),o={},a={},n=l[0].morphTargetsRelative,r=new we;let h=0;for(let c=0;c<l.length;++c){const d=l[c];let f=0;if(t!==(d.index!==null))return console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index "+c+". All geometries must have compatible attributes; make sure index attribute exists among all geometries, or in none of them."),null;for(const p in d.attributes){if(!s.has(p))return console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index "+c+'. All geometries must have compatible attributes; make sure "'+p+'" attribute exists among all geometries, or in none of them.'),null;o[p]===void 0&&(o[p]=[]),o[p].push(d.attributes[p]),f++}if(f!==s.size)return console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index "+c+". Make sure all geometries have the same number of attributes."),null;if(n!==d.morphTargetsRelative)return console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index "+c+". .morphTargetsRelative must be consistent throughout all geometries."),null;for(const p in d.morphAttributes){if(!i.has(p))return console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index "+c+".  .morphAttributes must be consistent throughout all geometries."),null;a[p]===void 0&&(a[p]=[]),a[p].push(d.morphAttributes[p])}if(e){let p;if(t)p=d.index.count;else if(d.attributes.position!==void 0)p=d.attributes.position.count;else return console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index "+c+". The geometry must have either an index or a position attribute"),null;r.addGroup(h,p,c),h+=p}}if(t){let c=0;const d=[];for(let f=0;f<l.length;++f){const p=l[f].index;for(let u=0;u<p.count;++u)d.push(p.getX(u)+c);c+=l[f].attributes.position.count}r.setIndex(d)}for(const c in o){const d=Yt(o[c]);if(!d)return console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed while trying to merge the "+c+" attribute."),null;r.setAttribute(c,d)}for(const c in a){const d=a[c][0].length;if(d!==0){r.morphAttributes=r.morphAttributes||{},r.morphAttributes[c]=[];for(let f=0;f<d;++f){const p=[];for(let m=0;m<a[c].length;++m)p.push(a[c][m][f]);const u=Yt(p);if(!u)return console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed while trying to merge the "+c+" morphAttribute."),null;r.morphAttributes[c].push(u)}}}return r}function Yt(l){let e,t,s,i=-1,o=0;for(let h=0;h<l.length;++h){const c=l[h];if(e===void 0&&(e=c.array.constructor),e!==c.array.constructor)return console.error("THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.array must be of consistent array types across matching attributes."),null;if(t===void 0&&(t=c.itemSize),t!==c.itemSize)return console.error("THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.itemSize must be consistent across matching attributes."),null;if(s===void 0&&(s=c.normalized),s!==c.normalized)return console.error("THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.normalized must be consistent across matching attributes."),null;if(i===-1&&(i=c.gpuType),i!==c.gpuType)return console.error("THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.gpuType must be consistent across matching attributes."),null;o+=c.count*t}const a=new e(o),n=new F(a,t,s);let r=0;for(let h=0;h<l.length;++h){const c=l[h];if(c.isInterleavedBufferAttribute){const d=r/t;for(let f=0,p=c.count;f<p;f++)for(let u=0;u<t;u++){const m=c.getComponent(f,u);n.setComponent(f+d,u,m)}}else a.set(c.array,r);r+=c.count*t}return i!==void 0&&(n.gpuType=i),n}function x(l,e,t,s=0,i=0,o=0){const a=new it(l,e,t);return a.translate(s,i+e/2,o),a}function R(l,e,t,s=0,i=0,o=0,a=20){const n=new et(l,e,t,a);return n.translate(s,i+t/2,o),n}function Jt(l,e=0,t=0,s=0,i=16){const o=new Le(l,i,Math.max(6,i/2));return o.translate(e,t,s),o}function Z(l,e,t=0,s=0,i=0,o=24){const a=new fe(l,e,6,o);return a.rotateX(Math.PI/2),a.translate(t,s,i),a}function Oe(l){const e=l.map(s=>s.index?s.toNonIndexed():s);e.forEach(s=>{for(const i of Object.keys(s.attributes))["position","normal","uv"].includes(i)||s.deleteAttribute(i)});const t=no(e,!1);return l.forEach(s=>s.dispose()),e.forEach(s=>s.dispose()),t.computeBoundingBox(),t.computeBoundingSphere(),t}const N=()=>R(.78,.86,.12,0,0,0,28),es={workstation:()=>[N(),x(1.1,.06,.6,0,.62,0),x(.06,.5,.06,-.45,.12,-.2),x(.06,.5,.06,.45,.12,-.2),x(.06,.5,.06,-.45,.12,.2),x(.06,.5,.06,.45,.12,.2),x(.8,.5,.05,0,.74,-.15),x(.1,.1,.1,0,.68,-.1),x(.26,.56,.5,.62,.12,0)],laptop:()=>[N(),x(.8,.05,.55,0,.5,.05),(()=>{const l=x(.8,.5,.04,0,0,0);return l.rotateX(-.25),l.translate(0,.55,-.22),l})(),x(.9,.38,.62,0,.12,0)],printer:()=>[N(),x(.9,.55,.7,0,.12,0),x(.7,.05,.5,0,.7,.05),x(.6,.12,.25,0,.32,.42)],web_server:()=>[N(),x(.7,1.25,.8,0,.12,0),x(.72,.04,.82,0,.5,0),x(.72,.04,.82,0,.9,0),Jt(.16,0,1.6,0,12),R(.02,.02,.25,0,1.37,0,6)],mail_server:()=>[N(),x(.7,1.15,.8,0,.12,0),x(.5,.32,.04,0,.62,.42),(()=>{const l=new Ct(.2,.18,4);return l.rotateY(Math.PI/4),l.translate(0,1.38,0),l})()],app_server:()=>[N(),x(.62,1.4,.72,0,.12,0),x(.64,.05,.74,0,.6,0),x(.64,.05,.74,0,1.05,0),Z(.32,.03,0,1.6,0,18)],vpn_gateway:()=>[N(),x(1,.45,.7,0,.12,0),R(.03,.03,.7,-.35,.57,0,6),R(.03,.03,.7,.35,.57,0,6),Z(.22,.04,0,.9,0,16)],file_server:()=>[N(),x(.9,1,.8,0,.12,0),x(.8,.12,.05,0,.35,.41),x(.8,.12,.05,0,.6,.41),x(.8,.12,.05,0,.85,.41)],database:()=>[N(),R(.5,.5,.34,0,.14,0,28),R(.5,.5,.34,0,.52,0,28),R(.5,.5,.34,0,.9,0,28),Z(.5,.03,0,.5,0,28),Z(.5,.03,0,.88,0,28)],storage:()=>[N(),x(1,.8,.9,0,.12,0),x(.9,.3,.8,0,.92,0),x(.92,.04,.05,0,.5,.46)],pki_server:()=>[N(),x(.7,1.1,.7,0,.12,0),Z(.18,.06,0,1.5,0,14),x(.1,.32,.1,0,1.22,0)],domain_controller:()=>[R(.9,1,.18,0,0,0,32),x(.8,1.6,.8,0,.18,0),(()=>{const l=new Ct(.58,.7,4);return l.rotateY(Math.PI/4),l.translate(0,2.13,0),l})(),Z(.72,.04,0,.6,0,32),Z(.72,.04,0,1.3,0,32)],rack_server:()=>[x(.92,.46,.84,0,0,0),x(.8,.06,.02,0,.2,.43)],iot_camera:()=>[N(),R(.05,.05,.9,0,.12,0,8),x(.18,.18,.4,0,1,.1),R(.07,.07,.1,0,0,0,12)],iot_sensor:()=>[N(),R(.18,.22,.5,0,.12,0,12),R(.015,.015,.55,0,.62,0,6),Jt(.06,0,1.2,0,8)],mqtt_broker:()=>[N(),x(.6,.8,.6,0,.12,0),Z(.3,.03,0,1.1,0,18),Z(.42,.025,0,1.25,0,22)],plc:()=>[N(),x(1,.6,.4,0,.12,0),x(.12,.42,.06,-.3,.2,.22),x(.12,.42,.06,0,.2,.22),x(.12,.42,.06,.3,.2,.22)]},ts={iot_camera:l=>(l[3].rotateX(Math.PI/2),l[3].translate(0,1.09,.32),l)},ss={default:()=>[R(.7,.78,.12,0,0,0,10),x(.7,1,.7,0,.12,0)],workstation:()=>[R(.7,.78,.12,0,0,0,10),x(1,.7,.6,0,.12,0)],database:()=>[R(.7,.78,.12,0,0,0,10),R(.5,.5,1.1,0,.12,0,10)],domain_controller:()=>[R(.9,1,.18,0,0,0,10),x(.8,1.6,.8,0,.18,0)],rack_server:()=>[x(.92,.46,.84,0,0,0)]},St=new Map;function ve(l,e="high"){const t=`${l}:${e}`;if(St.has(t))return St.get(t);let s;e==="low"?s=(ss[l]||ss.default)():(s=(es[l]||es.app_server)(),ts[l]&&(s=ts[l](s)));const i=Oe(s);return i.name=t,St.set(t,i),i}function ro(l){return l==="rack_server"?.5:ve(l,"high").boundingBox.max.y}function lo(l=8){const e=.35+l*.62+.2;return Oe([x(1.1,.08,1,0,0,0),x(1.1,.08,1,0,e-.08,0),x(.06,e,.06,-.52,0,-.47),x(.06,e,.06,.52,0,-.47),x(.06,e,.06,-.52,0,.47),x(.06,e,.06,.52,0,.47)])}function co(l){if(l==="firewall"){const e=[x(2.6,1.7,.36,0,0,0)];for(let t=0;t<6;t+=1)e.push(x(.08,1.78,.48,-1.1+t*.44,0,0));return Oe(e)}return l==="router"?Oe([R(.9,1,.32,0,0,0,32),R(.04,.04,.9,-.6,.32,0,6),R(.04,.04,.9,.6,.32,0,6),R(.04,.04,.9,0,.32,-.6,6),Z(.95,.05,0,.34,0,32)]):l==="switch"?Oe([x(1.5,.24,.8,0,0,0),x(1.3,.04,.04,0,.12,.41)]):l==="internet"?new $s(3.2,2):x(1,1,1)}function ho(l,e=96){const t=Math.max(8,e),s=new Float32Array(t*2*3),i=new Float32Array(t*2*3),o=new Float32Array(t*2),a=new Float32Array(t*2),n=[];for(let h=0;h<t;h+=1){const c=h/(t-1),d=l.point(c),f=l.tangent(c);for(let p=0;p<2;p+=1){const u=h*2+p;s.set(d,u*3),i.set(f,u*3),o[u]=p===0?-1:1,a[u]=c}if(h<t-1){const p=h*2;n.push(p,p+1,p+2,p+1,p+3,p+2)}}const r=new we;return r.setAttribute("position",new F(s,3)),r.setAttribute("aTangent",new F(i,3)),r.setAttribute("aSide",new F(o,1)),r.setAttribute("aU",new F(a,1)),r.setIndex(n),r.computeBoundingSphere(),r}class uo{constructor(e){this.world=e,this.group=new K,this.group.name="effects",e.engine.scene.add(this.group),this.active=[],this.rng=fo(7),this.circle=new qs(1,64),this.packetGeo=new Et(.28,0),this.cubeGeo=new it(.22,.22,.22),this.frameGeo=new Be(.9,.6),this.counts={spawned:0}}get particles(){return this.world.particles}color(e){return this.world.colors[e]||this.world.colors.conduit}get reduced(){return this.world.engine.reducedMotion}add(e){return this.active.push(e),this.counts.spawned+=1,e}trail(e,{color:t="happened",speed:s=1,thin:i=!1,result:o="success"}={}){if(!e||e.length<2)return null;const a=ye(e,{kind:"catmull",samples:10}),n=ho(a,Math.min(240,Math.max(32,Math.round(a.length*3)))),r=Si(this.color(t));r.uniforms.uWidth.value=i?.09:.2,r.uniforms.uTail.value=Math.min(.6,9/Math.max(a.length,1));const h=new S(n,r);h.renderOrder=6,h.frustumCulled=!1,this.group.add(h);const c=this.reduced?.01:Math.max(.6,Math.min(3.2,a.length/(22*s))),d=o==="blocked"?.94:1;let f=0,p=1;const u=a.point(0),m=this;return this.add({kind:"trail",path:a,update(v){f+=v;const g=Math.min(1,f/c)*d;if(r.uniforms.uHead.value=g+(g>=d?(f-c)*.4:0),g<d&&!m.reduced&&m.rng()<.6){const y=a.point(g);m.particles.emitOne(y,[(m.rng()-.5)*.6,m.rng()*.6,(m.rng()-.5)*.6],{life:.5,size:.16,kind:W.spark})}return f>c&&(p-=v*.9,r.uniforms.uFade.value=Math.max(0,p)),u.splice(0,3,...a.point(Math.min(1,g))),p>0},dispose(){h.removeFromParent(),n.dispose(),r.dispose()}})}shockwave(e,{color:t="happened",size:s=6,duration:i=1.1}={}){const o=bi(this.color(t)),a=new S(this.circle,o);a.rotation.x=-Math.PI/2,a.position.set(e[0],.06,e[2]),a.scale.setScalar(s),a.renderOrder=4,this.group.add(a);let n=0;const r=this.reduced?.4:i;return this.add({kind:"shockwave",update(h){return n+=h,o.uniforms.uProgress.value=Math.min(1,n/r),n<r},dispose(){a.removeFromParent(),o.dispose()}})}burst(e,{color:t="happened",count:s=50,kind:i=W.spark,speed:o=4}={}){this.reduced&&(s=Math.round(s/4));const a=this.world.engine.quality.particles;return this.particles.burst([e[0],e[1]+1,e[2]],{count:Math.min(s,Math.round(a/20)),kind:i,speed:o,rng:this.rng}),null}packet(e,{encrypted:t=!0,tampered:s=!1}={}){if(!e||e.length<2)return null;const i=ye(e,{kind:"catmull",samples:8}),o=this.color(s?"happened":t?"encrypted":"conduit"),a=new H({color:o,emissive:o,emissiveIntensity:2.4,metalness:.3,roughness:.3}),n=_i(a,this.color("happened")),r=new S(this.packetGeo,a);r.renderOrder=7,this.group.add(r);const h=this.reduced?.4:Math.max(.8,Math.min(3.5,i.length/16)),c=s?.5:2;let d=0,f=!1;const p=this;return this.add({kind:"packet",update(u){d+=u;const m=Math.min(1,d/h);if(!f){const v=i.point(Math.min(m,c));r.position.set(v[0],v[1],v[2]),r.rotation.y+=u*4,r.rotation.x+=u*2.5,!p.reduced&&p.rng()<.7&&p.particles.emitOne(v,[0,.25,0],{life:.7,size:.34,kind:t?W.lock:W.spark})}return m>=c&&!f&&(f=!0,p.particles.burst(i.point(c),{count:36,speed:3.2,kind:W.shard,size:.3,rng:p.rng}),p.world.engine.pulseAberration(.8)),f?(n.uDissolve.value=Math.min(1,n.uDissolve.value+u*1.4),n.uDissolve.value<1):m<1},dispose(){r.removeFromParent(),a.dispose()}})}exfil(e,{megabytes:t=0}={}){if(!e||e.length<2)return null;const s=ye(e,{kind:"catmull",samples:8}),i=s.sample(32),o=Math.min(120,30+Math.round(t/8));this.particles.stream(i,{count:o,duration:2.2,life:.55,size:.3,kind:W.exfil,rng:this.rng});const a=this.color("happened"),n=new H({color:a,emissive:a,emissiveIntensity:1.8}),r=Array.from({length:4},()=>{const c=new S(this.cubeGeo,n);return this.group.add(c),c});let h=0;return this.add({kind:"exfil",update(c){return h+=c,r.forEach((d,f)=>{const p=(h*.45+f*.18)%1,u=s.point(p);d.position.set(u[0],u[1],u[2]),d.rotation.y+=c*3}),h<3.2},dispose(){r.forEach(c=>c.removeFromParent()),n.dispose()}})}image(e,{detected:t=!1}={}){if(!e||e.length<2)return null;const s=ye(e,{kind:"catmull",samples:8}),i=this.color(t?"detected":"happened"),o=new O({color:i,transparent:!0,opacity:.85,side:xe}),a=new S(this.frameGeo,o),n=new Pt(new Qs(this.frameGeo),new At({color:this.color("encrypted")}));a.add(n),this.group.add(a);let r=0;const h=this.reduced?.4:2.4;return this.add({kind:"image",update(c){r+=c;const d=s.point(Math.min(1,r/h));return a.position.set(d[0],d[1]+.4,d[2]),a.lookAt(a.position.x,a.position.y,a.position.z+1),a.rotation.y=r*2,r<h+.2},dispose(){a.removeFromParent(),n.geometry.dispose(),n.material.dispose(),o.dispose()}})}scan(e){this.shockwave(e,{color:"conduit",size:4.5,duration:1.6});const t=new O({color:this.color("conduit"),transparent:!0,opacity:.25,side:xe,depthWrite:!1,blending:j}),s=new S(new Be(2.6,2.6),t);s.position.set(e[0],1.3,e[2]),this.group.add(s);let i=0;return this.add({kind:"scan",update(o){return i+=o,s.rotation.y=i*6,t.opacity=.25*(1-i/1.2),i<1.2},dispose(){s.removeFromParent(),s.geometry.dispose(),t.dispose()}})}rings(e,{color:t="defended",count:s=3}={}){const i=new O({color:this.color(t),transparent:!0,opacity:.9,blending:j,depthWrite:!1}),o=new fe(.9,.04,6,40),a=Array.from({length:s},(r,h)=>{const c=new S(o,i);return c.rotation.x=Math.PI/2,c.position.set(e[0],.2+h*.3,e[2]),this.group.add(c),c});let n=0;return this.add({kind:"rings",update(r){return n+=r,a.forEach((h,c)=>{h.position.y=e[1]+.2+c*.35+n*1.8,h.scale.setScalar(1+n*.4)}),i.opacity=Math.max(0,.9-n*.6),n<1.5},dispose(){a.forEach(r=>r.removeFromParent()),o.dispose(),i.dispose()}})}update(e){this.active=this.active.filter(t=>{let s=!1;try{s=t.update(e)}catch{s=!1}return s||t.dispose(),s})}clear(){this.active.forEach(e=>e.dispose()),this.active=[]}dispose(){this.clear(),this.circle.dispose(),this.packetGeo.dispose(),this.cubeGeo.dispose(),this.frameGeo.dispose(),this.group.removeFromParent()}}function fo(l){let e=l>>>0;return()=>{e=e+1831565813>>>0;let t=e;return t=Math.imul(t^t>>>15,t|1),t^=t+Math.imul(t^t>>>7,t|61),((t^t>>>14)>>>0)/4294967296}}const mo=new Set(["initial_access","exploit","lateral_move","brute_force"]);function Eo(l){return l?l.actor==="precog"?"predicted":l.actor==="defender"?"defended":l.actor==="attacker"?l.result==="blocked"||l.result==="redirected"?"defended":"happened":"neutral":"neutral"}function po(l){if(!l||typeof l!="object")return[];const e=[],t=Array.isArray(l.path)?l.path:[],s=Array.isArray(l.links)?l.links:[],i=l.detail||{},{action:o,result:a,actor:n}=l;if(n==="attacker"){if(o==="scan")return e.push({type:"scan",at:l.target||l.source,result:a}),t.length>1&&e.push({type:"trail",path:t,links:s,color:"happened",speed:1.6,result:a,thin:!0}),e;if(o==="persist")return[{type:"anchor",at:l.target,color:"happened"}];if(o==="send_encrypted"){const r=i.packet||{};return[{type:"packet",path:t,links:s,encrypted:!0,tampered:!!r.tampered,color:r.tampered?"defended":"happened",bytes:r.bytes||0}]}return o==="hide_in_image"?(e.push({type:"image",path:t,links:s,detected:a==="detected",blocked:a==="blocked"}),a==="detected"&&e.push({type:"alert",at:l.source,color:"detected"}),e):o==="exfiltrate"?a==="blocked"?[{type:"shockwave",at:l.source,color:"defended"}]:[{type:"exfil",path:t,links:s,from:l.source,megabytes:i.megabytes||0,detected:!!i.detected}]:(mo.has(o)&&(t.length>1&&e.push({type:"trail",path:t,links:s,color:"happened",result:a,speed:1}),a==="success"?(e.push({type:"impact",at:l.target,color:"happened"}),e.push({type:"shockwave",at:l.target,color:"happened"}),e.push({type:"focus",at:l.target})):a==="blocked"?(e.push({type:"shield-hit",at:l.target,color:"defended"}),e.push({type:"shockwave",at:l.target,color:"defended"})):a==="redirected"?e.push({type:"twin-hit",at:l.target,color:"defended"}):a==="detected"?e.push({type:"alert",at:l.target,color:"detected"}):e.push({type:"fizzle",at:l.target})),e)}if(n==="defender"){if(a!=="success")return[];switch(o){case"contain":return[{type:"shield",at:l.target},{type:"shockwave",at:l.target,color:"defended"}];case"shadow":return[{type:"twin",at:l.target}];case"cut_channel":return[{type:"cut",links:s.length?s:[l.target]}];case"isolate_zone":return[{type:"dome",zone:l.target}];case"rotate_keys":return[{type:"rotate",links:s}];case"patch":return[{type:"patch",at:l.target}];case"deploy_decoy":return[{type:"decoy",at:l.target,host:i.host||null}];case"inspect":return[{type:"inspect",links:s,at:l.target}];default:return[]}}return n==="precog"?o==="forecast"?[{type:"forecast",from:l.source,targets:i.targets||[],forecastId:i.forecast_id||null}]:[{type:"forecast-resolve",hit:a==="hit",at:l.target}]:n==="system"&&o==="game_over"?[{type:"outcome",status:l.result,text:l.summary}]:e}const vo={wan:.17,trunk:.13,uplink:.1,access:.05},go={wan:.22,trunk:.2,uplink:.16,access:.1},Tt=new I().makeScale(0,0,0);class yo extends ai{constructor(e){super(),this.path=e}getPoint(e,t=new T){const s=this.path.point(e);return t.set(s[0],s[1],s[2])}}class Po{constructor(e,t,{onLabelClick:s}={}){this.engine=e,this.colors=t,this.light=!!t.light,this.onLabelClick=s,this.root=new K,this.root.name="world",e.scene.add(this.root),this.static=new K,this.static.name="static",this.root.add(this.static),this.dynamic=new K,this.dynamic.name="dynamic",this.root.add(this.dynamic),this.network=null,this.layout=null,this.session=null,this.selection=null,this.hover=null,this.instancing=!0,this.materialModel="pbr",this.labelMode=e.quality.labels,this.persistent=new Map,this.labels=new Map,this.forecastOverride=null,this.showBounds=!1,this.lodCounts={high:0,low:0},this.time=0,this._lodTimer=0,this._buildEnvironment(),this.particles=new Yi(t,e.quality.particles*2,e.renderer.getPixelRatio()),e.scene.add(this.particles.points),this.effects=new uo(this),e.on("debugview",i=>this.applyDebugView(i)),e.on("quality",i=>this._onQuality(i))}_buildEnvironment(){const{scene:e}=this.engine,t=this.colors,s=new Zs(this.engine.renderer);this.envMap=s.fromScene(new Xi,.04).texture,s.dispose(),e.environment=this.envMap,e.environmentIntensity=.35,this.sky=new S(new Le(900,32,16),Ti(t.skyTop,t.skyHorizon,!this.light)),this.sky.name="sky",this.sky.frustumCulled=!1,e.add(this.sky),e.fog=new Ks(t.skyHorizon.clone(),.0042),this.ambient=new Xs(t.skyHorizon.clone().lerp(new z(1,1,1),.35),t.ground,.9),this.ambient.name="ambient-hemisphere",e.add(this.ambient);const i=new Bt(new z(1,1,1),2.1);i.name="key-light",i.position.set(40,70,30),i.castShadow=this.engine.quality.shadows,i.shadow.mapSize.set(this.engine.quality.shadowMapSize,this.engine.quality.shadowMapSize),i.shadow.bias=-4e-4,i.shadow.normalBias=.03,i.shadow.radius=4,e.add(i),e.add(i.target),this.keyLight=i,this.engine.keyLight=i;const o=new Bt(t.conduit,.6);o.position.set(-50,20,-40),o.name="rim-light",e.add(o),this.rimLight=o,this.spot=new Ys(new z(1,1,1),0,40,Math.PI/9,.45,1.2),this.spot.name="selection-spotlight",this.spot.castShadow=!1,e.add(this.spot),e.add(this.spot.target),this.breachLights=Array.from({length:4},(a,n)=>{const r=new hs(t.happened,0,9,1.6);return r.name=`breach-light-${n}`,e.add(r),r}),this._buildGround()}_buildGround(){var i,o,a,n,r,h;(i=this.ground)==null||i.removeFromParent(),(a=(o=this.ground)==null?void 0:o.geometry)==null||a.dispose(),(n=this.ground)!=null&&n.dispose?this.ground.dispose():(h=(r=this.ground)==null?void 0:r.material)==null||h.dispose();const e=1200,t=new Be(e,e);let s;if(this.engine.quality.reflections){const c={...Ie,uniforms:$.clone(Ie.uniforms)};s=new at(t,{clipBias:.003,textureWidth:1024,textureHeight:1024,color:new z(1,1,1),shader:c}),s.material.uniforms.uGround.value.copy(this.colors.ground),s.material.uniforms.uGrid.value.copy(this.colors.grid),s.material.uniforms.uReflect.value=this.light?.12:.32}else s=new S(t,Di(this.colors));s.rotation.x=-Math.PI/2,s.name="ground",s.receiveShadow=!0,this.engine.scene.add(s),this.ground=s,this.shadowCatcher||(this.shadowCatcher=new S(new Be(e,e),new Js({opacity:.38})),this.shadowCatcher.rotation.x=-Math.PI/2,this.shadowCatcher.position.y=.01,this.shadowCatcher.receiveShadow=!0,this.shadowCatcher.name="shadow-catcher",this.engine.scene.add(this.shadowCatcher))}_onQuality(e){this._buildGround(),this.labelMode=e.labels,this.particles.material.uniforms.uPixelRatio.value=this.engine.renderer.getPixelRatio(),this._refreshLabels()}build(e){this.clearNetwork(),this.network=e,this.layout=oo(e),this.hostsById=Object.fromEntries(e.hosts.map(h=>[h.id,h])),this.infraById=Object.fromEntries((e.infra||[]).map(h=>[h.id,h])),this._buildDistricts(),this._buildHosts(),this._buildRacks(),this._buildInfra(),this._buildConduits(),this._buildMarkers(),this.particles.ambient(this.layout.bounds,Math.round(this.engine.quality.particles/10));const{minX:t,maxX:s,minZ:i,maxZ:o}=this.layout.bounds,a=Math.max(s-t,o-i),n=this.keyLight.shadow.camera;n.left=-a*.7,n.right=a*.7,n.top=a*.7,n.bottom=-a*.7,n.near=1,n.far=260,n.updateProjectionMatrix();const r=this.layout.bounds.center;return this.keyLight.position.set(r[0]+45,80,r[2]+35),this.keyLight.target.position.set(r[0],0,r[2]),this.engine.scene.fog.density=Math.min(.006,.9/Math.max(a,60)),this.layout}clearNetwork(){var t;(t=this.effects)==null||t.clear();for(const s of this.persistent.values())s.dispose();this.persistent.clear();for(const s of this.labels.values())s.removeFromParent(),s.element.remove();this.labels.clear();const e=s=>{s.traverse(i=>{var a;i.isCSS2DObject&&i.element.remove(),i.geometry&&!((a=i.geometry.userData)!=null&&a.shared)&&i.geometry.dispose(),(i.material?Array.isArray(i.material)?i.material:[i.material]:[]).forEach(n=>n.dispose())}),s.clear()};e(this.static),e(this.dynamic),this.hostLayer=null}nodePosition(e,t=0){var o,a;const s=(o=this.layout)==null?void 0:o.nodes[e];if(!s)return null;const i=s.kind==="host"?s.rack?.25:ro((a=this.hostsById[e])==null?void 0:a.type):s.type==="internet"?0:s.type==="firewall"?1.7:.5;return[s.position[0],s.position[1]+i*t,s.position[2]]}_buildDistricts(){const e=this.colors;for(const t of this.layout.districts){const[s,i]=t.size,o=Dt(s,i,1.4),a=new Gt(o,{depth:.3,bevelEnabled:!0,bevelSize:.12,bevelThickness:.08,bevelSegments:2,curveSegments:6});a.rotateX(-Math.PI/2);const n=e[`zone_${t.id}`]||e.conduit,r=new H({color:e.ground.clone().lerp(e.hostBody,this.light?.05:.16).lerp(n,this.light?.06:.022),metalness:.3,roughness:.7}),h=new S(a,r);h.position.set(t.center[0],0,t.center[1]),h.receiveShadow=!0,h.name=`district-${t.id}`,h.userData={kind:"zone",id:t.id},this.static.add(h);const c=Dt(s+.5,i+.5,1.6);c.holes.push(Dt(s+.1,i+.1,1.45));const d=new Gt(c,{depth:.06,bevelEnabled:!1,curveSegments:6});d.rotateX(-Math.PI/2);const f=new S(d,new O({color:n.clone().multiplyScalar(this.light?1:1.8),toneMapped:!1}));f.position.set(t.center[0],.36,t.center[1]),f.name=`district-edge-${t.id}`,this.static.add(f);const p=this._label(`<b>${ue(t.name)}</b><span>${t.hostCount} host${t.hostCount===1?"":"s"}</span>`,"rng-label rng-label-zone",{kind:"zone",id:t.id});p.position.set(t.center[0],.6,t.center[1]+i/2+.9),p.center.set(.5,0),this.static.add(p),this.labels.set(`zone:${t.id}`,p)}this.pickZones=this.static.children.filter(t=>{var s;return((s=t.userData)==null?void 0:s.kind)==="zone"})}_hostColor(e,t){var n,r;const s=this.colors,i=this.hostsById[e],o=s.hostBody.clone().lerp(s[`zone_${i==null?void 0:i.zone}`]||s.conduit,.22),a=(t==null?void 0:t.state)||"normal";return this.debugView==="lod"?null:a==="compromised"?s.happened.clone().multiplyScalar(1.6):a==="contained"?s.defended.clone().multiplyScalar(.9):a==="shadowed"?s.shadow.clone().multiplyScalar(1.1):((n=this.selection)==null?void 0:n.kind)==="host"&&this.selection.id===e?o.multiplyScalar(1.9):((r=this.hover)==null?void 0:r.kind)==="host"&&this.hover.id===e?o.multiplyScalar(1.45):o}_hostMaterial(e=null){var i;const t={vertexColors:!1},s=this.materialModel==="phong"?new ei({...t,color:e||new z(1,1,1),specular:new z(.55,.6,.65),shininess:70,emissive:new z(.22,.22,.22)}):new H({...t,color:e||new z(1,1,1),metalness:.62,roughness:.34,emissive:new z(.22,.22,.22),envMapIntensity:.9});return s.onBeforeCompile=o=>{o.fragmentShader=o.fragmentShader.replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
#ifdef USE_INSTANCING_COLOR
 totalEmissiveRadiance *= vColor;
#endif`)},s.customProgramCacheKey=()=>`host-${this.materialModel}`,s.userData.base={color:s.color.clone(),specular:(i=s.specular)==null?void 0:i.clone(),metalness:s.metalness,roughness:s.roughness},s}_buildHosts(){const e=[];for(const c of this.network.hosts){if(c.decoy)continue;const d=this.layout.nodes[c.id];d&&e.push({id:c.id,type:c.type,position:d.position,lod:"high"})}const t=new Map;e.forEach(c=>{t.has(c.type)||t.set(c.type,[]),t.get(c.type).push(c)});const s={entries:Object.fromEntries(e.map(c=>[c.id,c])),meshes:[],pick:new Map,byType:t,individual:[]},i=new I;if(this.instancing)for(const[c,d]of t)for(const f of["high","low"]){const p=ve(c,f);p.userData.shared=!0;const u=new Je(p,this._hostMaterial(),d.length);u.name=`hosts-${c}-${f}`,u.castShadow=f==="high",u.receiveShadow=!0,u.userData={kind:"host-instances",type:c,lod:f},d.forEach((m,v)=>{m.index=v,i.makeTranslation(m.position[0],m.position[1],m.position[2]),u.setMatrixAt(v,f==="high"?i:Tt),u.setColorAt(v,this._hostColor(m.id,null))}),u.instanceMatrix.needsUpdate=!0,u.instanceColor.needsUpdate=!0,this.static.add(u),s.meshes.push(u),d.forEach(m=>s.pick.set(`${u.uuid}:${m.index}`,m.id))}else for(const c of e){const d=ve(c.type,"high");d.userData.shared=!0;const f=new S(d,this._hostMaterial(this._hostColor(c.id,null)));f.material.emissive.copy(f.material.color).multiplyScalar(.22),f.position.set(...c.position),f.castShadow=!0,f.receiveShadow=!0,f.name=`host-${c.id}`,f.userData={kind:"host",id:c.id},this.static.add(f),s.individual.push(f),c.mesh=f}const o=new fe(.95,.05,6,40);o.rotateX(Math.PI/2);const a=new Je(o,new O({toneMapped:!1}),e.length);a.name="state-halos",e.forEach((c,d)=>{c.halo=d,i.makeTranslation(c.position[0],c.position[1]+.16,c.position[2]),a.setMatrixAt(d,c.position[1]>.5?Tt:i),a.setColorAt(d,this.colors.conduit.clone().multiplyScalar(.5))}),a.instanceColor.needsUpdate=!0,this.static.add(a),s.halo=a;const{center:n,radius:r}=this.layout.bounds,h=new us(new T(n[0],3,n[2]),r+14);for(const c of[...s.meshes,a])c.boundingSphere=h.clone();this.hostLayer=s;for(const c of this.network.hosts.filter(d=>d.decoy))this._ensureDecoy(c)}_buildRacks(){const e=new Map;for(const n of Object.values(this.layout.nodes))n.rack&&n.rackBase&&e.set(n.rack,n.rackBase);if(!e.size)return;const s=lo(8),i=new H({color:this.colors.hostBody.clone().multiplyScalar(.7),metalness:.8,roughness:.3}),o=new Je(s,i,e.size),a=new I;[...e.values()].forEach((n,r)=>{a.makeTranslation(n[0],0,n[2]),o.setMatrixAt(r,a)}),o.castShadow=!0,o.receiveShadow=!0,o.name="rack-frames",this.static.add(o)}_buildInfra(){this.infraMeshes=[];const e=this.colors;for(const t of this.network.infra||[]){const s=this.layout.nodes[t.id];if(!s)continue;const i=co(t.type);let o;if(t.type==="internet"){o=new K;const a=new S(i,new O({color:e.conduit.clone().multiplyScalar(1.4),wireframe:!0,transparent:!0,opacity:.55,toneMapped:!1})),n=new S(new Le(2.3,32,16),new H({color:e.skyHorizon,emissive:e.conduit,emissiveIntensity:.55,metalness:.2,roughness:.6}));o.add(a,n),o.userData.spin=a}else{const a=t.type==="firewall"?e.zone_dmz:t.type==="router"?e.zone_core:e.hostTrim;if(o=new S(i,new H({color:e.hostBody,emissive:a,emissiveIntensity:t.type==="firewall"?.55:.35,metalness:.7,roughness:.32})),o.castShadow=!0,t.type==="firewall"){const n=this.layout.districts.find(r=>r.id===(t.id==="edge-fw"?"dmz":"datacenter"));n&&o.lookAt(n.center[0],0,n.center[1])}}if(o.position.set(...s.position),o.name=`infra-${t.id}`,o.userData={...o.userData,kind:"infra",id:t.id},o.traverse(a=>{a.userData.kind="infra",a.userData.id=t.id}),this.static.add(o),this.infraMeshes.push(o),t.type!=="switch"){const a=this._label(`<b>${ue(t.name||t.id)}</b>`,"rng-label rng-label-infra",{kind:"infra",id:t.id});a.position.set(s.position[0],s.position[1]+(t.type==="internet"?4.2:2.3),s.position[2]),this.static.add(a),this.labels.set(`infra:${t.id}`,a)}}}_buildConduits(){const e=this.network.links||[];this.linkIndex=new Map,this.linkPaths=new Map;const t=[];if(e.forEach((r,h)=>{const c=this.nodePosition(r.a,.55),d=this.nodePosition(r.b,.55);if(!c||!d)return;const f=Kt(c,d,go[r.kind]||.12,3),p=ye(f,{kind:"catmull",samples:12});this.linkPaths.set(r.id,{path:p,a:r.a,b:r.b,kind:r.kind}),this.linkIndex.set(r.id,h);const u=Math.max(8,Math.min(64,Math.round(p.length*1.6))),m=r.kind==="access"?5:8,v=new ti(new yo(p),u,vo[r.kind]||.06,m,!1),g=v.attributes.position.count,y=new Float32Array(g).fill(h),w=new Float32Array(g),b=new Float32Array(g).fill(p.length);for(let M=0;M<=u;M+=1)for(let E=0;E<=m;E+=1)w[M*(m+1)+E]=M/u;v.setAttribute("aLink",new F(y,1)),v.setAttribute("aU",new F(w,1)),v.setAttribute("aLen",new F(b,1)),v.deleteAttribute("uv"),t.push(v)}),!t.length)return;const s=xo(t);t.forEach(r=>r.dispose());const i=Math.max(1,e.length);this.linkData=new Float32Array(i*4),this.linkTexture=new zt(this.linkData,i,1,si,os),this.linkTexture.needsUpdate=!0,e.forEach((r,h)=>{this.linkData[h*4]=r.base_load??.3});const o=wi(this.colors,this.linkTexture,i);this.conduits=new S(s,o),this.conduits.name="conduits-merged",this.conduits.renderOrder=3,this.conduits.frustumCulled=!1,this.static.add(this.conduits);const a=[];e.forEach(r=>{const h=this.linkPaths.get(r.id);if(!h)return;const c=h.path.sample(10);for(let d=0;d<c.length-1;d+=1)a.push(...c[d],...c[d+1])});const n=new we;n.setAttribute("position",new Vt(a,3)),this.linkProxy=new Pt(n,new At({visible:!1})),this.linkProxy.name="link-pick-proxy",this.linkProxy.userData.segmentLinks=e.filter(r=>this.linkPaths.has(r.id)).flatMap(r=>Array(9).fill(r.id)),this.static.add(this.linkProxy)}_buildMarkers(){const e=this.colors;this.attackerToken=new S(new Et(.42,0),new H({color:e.happened,emissive:e.happened,emissiveIntensity:2.2,roughness:.2,metalness:.3})),this.attackerToken.name="attacker-token",this.attackerToken.visible=!1,this.dynamic.add(this.attackerToken);const t=new fe(1.25,.05,8,64);t.rotateX(Math.PI/2),this.selectionRing=new S(t,new O({color:e.label,transparent:!0,opacity:.9,toneMapped:!1})),this.selectionRing.name="selection-ring",this.selectionRing.visible=!1,this.dynamic.add(this.selectionRing);const s=this.network.crown_jewel;if(s&&this.layout.nodes[s]){const i=this.nodePosition(s,1),o=new S(new et(.04,.32,7,12,1,!0),new O({color:e.zone_core,transparent:!0,opacity:.35,blending:j,depthWrite:!1,toneMapped:!1}));o.position.set(i[0],i[1]+3.6,i[2]),o.name="crown-jewel-beacon",this.dynamic.add(o)}}_label(e,t,s){const i=document.createElement("div");i.className=t,i.innerHTML=e,s&&this.onLabelClick&&i.addEventListener("pointerdown",a=>{a.stopPropagation(),this.onLabelClick(s)});const o=new yi(i);return o.center.set(.5,1),o}pickTargets(){const e=this.hostLayer?this.instancing?this.hostLayer.meshes:this.hostLayer.individual:[],t=[...this.persistent.values()].filter(s=>s.kind==="decoy").map(s=>s.mesh);return[...e,...t,...(this.infraMeshes||[]).flatMap(s=>s.isGroup?s.children:[s]),this.linkProxy,...this.pickZones||[]].filter(Boolean)}resolveHit(e){var s,i,o,a,n;const t=e.object;if(t.isInstancedMesh&&t.userData.kind==="host-instances"){const r=(s=this.hostLayer)==null?void 0:s.pick.get(`${t.uuid}:${e.instanceId}`);return r?{kind:"host",id:r}:null}if(t===this.linkProxy){const r=t.userData.segmentLinks[Math.floor(e.index/2)];return r?{kind:"link",id:r}:null}return((i=t.userData)==null?void 0:i.kind)==="host"||((o=t.userData)==null?void 0:o.kind)==="decoy"?{kind:"host",id:t.userData.id}:((a=t.userData)==null?void 0:a.kind)==="infra"?{kind:"infra",id:t.userData.id}:((n=t.userData)==null?void 0:n.kind)==="zone"?{kind:"zone",id:t.userData.id}:null}screenPoints(){var e;return Object.values(((e=this.layout)==null?void 0:e.nodes)||{}).filter(t=>t.kind==="host").map(t=>({id:t.id,kind:"host",...this.engine.project(this.nodePosition(t.id,.5)||t.position)}))}sync(e){var o,a;if(this.session=e,!this.hostLayer||!e)return;const t=e.hosts||{},s=this.hostLayer,i=this.colors;for(const[n,r]of Object.entries(s.entries)){const h=t[n],c=this.debugView==="lod"?r.lod==="high"?i.conduit:i.predicted:this._hostColor(n,h);if(this.instancing)for(const p of s.meshes)p.userData.type===r.type&&p.setColorAt(r.index,c);else r.mesh&&(r.mesh.material.color.copy(c),r.mesh.material.emissive.copy(c).multiplyScalar(.22));const d=(h==null?void 0:h.state)||"normal",f=d==="compromised"?i.happened:d==="contained"?i.defended:d==="shadowed"?i.shadow:h!=null&&h.detected?i.detected:i.conduit.clone().multiplyScalar(.45);s.halo.setColorAt(r.halo,f.clone().multiplyScalar(d==="normal"?1:2))}if(s.meshes.forEach(n=>{n.instanceColor&&(n.instanceColor.needsUpdate=!0)}),s.halo.instanceColor.needsUpdate=!0,this.linkTexture){for(const[n,r]of this.linkIndex){const h=(o=e.links)==null?void 0:o[n];h&&(this.linkData[r*4]=Math.min(1,h.load??0),this.linkData[r*4+1]=h.state==="cut"?1:h.tampered?3:h.encrypted?2:0,this.linkData[r*4+3]=(((a=e.defender)==null?void 0:a.inspect_links)||[]).includes(n)?1:0)}this.linkTexture.needsUpdate=!0}this._syncPersistent(e),this._syncAttacker(e),this._syncForecast(this.forecastOverride||e.forecast),this._refreshLabels()}_syncAttacker(e){var i;const t=(i=e.attacker)==null?void 0:i.position,s=t?this.nodePosition(t,1):this.nodePosition("internet",0);this.attackerToken.visible=!!s&&e.status==="active",s&&(this.attackerTarget=[s[0],s[1]+1.4,s[2]])}_syncPersistent(e){const t=new Map,s=e.hosts||{};for(const[o,a]of Object.entries(s))this.layout.nodes[o]&&(a.decoy&&t.set(`decoy:${o}`,()=>this._decoyItem(o)),a.state==="contained"&&t.set(`shield:${o}`,()=>this._shieldItem(o)),a.state==="shadowed"&&t.set(`twin:${o}`,()=>this._twinItem(o)),a.state==="compromised"&&t.set(`breach:${o}`,()=>this._breachItem(o)),a.persistence&&t.set(`anchor:${o}`,()=>this._anchorItem(o)),a.detected&&a.state==="compromised"&&t.set(`eye:${o}`,()=>this._eyeItem(o)),(a.patched||[]).length&&t.set(`patch:${o}`,()=>this._patchItem(o)));for(const o of e.isolated_zones||[])t.set(`dome:${o}`,()=>this._domeItem(o));for(const[o,a]of this.persistent)t.has(o)||(a.dispose(),this.persistent.delete(o));for(const[o,a]of t)if(!this.persistent.has(o)){const n=a();n&&this.persistent.set(o,n)}const i=Object.entries(s).filter(([o,a])=>a.state==="compromised"&&this.layout.nodes[o]).map(([o])=>o);this.burning=i,this.breachLights.forEach((o,a)=>{const n=i[i.length-1-a];if(!n){o.intensity=0;return}const r=this.nodePosition(n,1);o.position.set(r[0],r[1]+1.2,r[2]),o.intensity=14})}_persistentMesh(e,t,s){return this.dynamic.add(e),{kind:t,mesh:e,update:s,dispose:()=>{e.removeFromParent(),e.traverse(i=>{var o;i.geometry&&!((o=i.geometry.userData)!=null&&o.shared)&&i.geometry.dispose(),i.material&&i.material.dispose()})}}}_shieldItem(e){const t=this.nodePosition(e,0),s=new S(new Le(1.45,48,24,0,Math.PI*2,0,Math.PI/1.9),qt(this.colors.defended));return s.position.set(t[0],t[1],t[2]),s.name=`shield-${e}`,s.renderOrder=8,this._persistentMesh(s,"shield",(i,o)=>{s.material.uniforms.uTime.value=o})}hitShield(e){const t=this.persistent.get(`shield:${e}`);t&&(t.mesh.material.uniforms.uHit.value=this.time,t.mesh.material.uniforms.uHitDir.value.set(.3,.6,.5))}_twinItem(e){const t=this.hostsById[e],s=this.nodePosition(e,0),i=ve((t==null?void 0:t.type)||"app_server","high"),o=new K,a=new S(i,Qt(this.colors.shadow));a.position.set(0,2.6,0),a.scale.setScalar(1.05);const n=new S(new et(.03,.03,2.4,6,1,!0),new O({color:this.colors.shadow,transparent:!0,opacity:.5,blending:j,depthWrite:!1}));n.position.y=1.5,o.add(a,n),o.position.set(s[0],s[1],s[2]),o.name=`twin-${e}`;const r=this._label("<b>Decoy twin</b><span>shadowed</span>","rng-label rng-label-twin",{kind:"host",id:e});return r.position.set(0,4.6,0),o.add(r),this._persistentMesh(o,"twin",(h,c)=>{a.material.uniforms.uTime.value=c,a.rotation.y=c*.6,a.position.y=2.6+Math.sin(c*1.4)*.12})}glitchTwin(e){const t=this.persistent.get(`twin:${e}`);if(!t)return;const s=t.mesh.children[0];s.material.uniforms.uGlitch.value=3,setTimeout(()=>{s.material&&(s.material.uniforms.uGlitch.value=.3)},1200)}_breachItem(e){const t=this.nodePosition(e,1),s=new S(new Et(.32,0),new H({color:this.colors.happened,emissive:this.colors.happened,emissiveIntensity:2.6,roughness:.15,metalness:.2}));s.position.set(t[0],t[1]+.9,t[2]),s.name=`breach-${e}`;const i=s.position.y;return this._persistentMesh(s,"breach",(o,a)=>{s.rotation.y=a*1.8,s.position.y=i+Math.sin(a*2.2+t[0])*.14})}_anchorItem(e){const t=this.nodePosition(e,0),s=new K,i=new S(new Ct(.22,1.4,6),new H({color:this.colors.happened,emissive:this.colors.happened,emissiveIntensity:1.2}));i.rotation.x=Math.PI,i.position.y=-.2;const o=new S(new fe(.55,.05,6,24),new O({color:this.colors.happened,toneMapped:!1}));return o.rotation.x=Math.PI/2,o.position.y=.05,s.add(i,o),s.position.set(t[0]+.9,t[1],t[2]+.9),s.name=`anchor-${e}`,this._persistentMesh(s,"anchor",(a,n)=>{o.scale.setScalar(1+.15*Math.sin(n*3))})}_eyeItem(e){const t=this.nodePosition(e,1),s=new S(new fe(.42,.045,6,28),new O({color:this.colors.detected,toneMapped:!1}));return s.position.set(t[0]-.8,t[1]+.5,t[2]),s.name=`detected-${e}`,this._persistentMesh(s,"eye",(i,o)=>{s.rotation.y=o*1.5})}_patchItem(e){const t=this.nodePosition(e,1),s=new it(.5,.12,.12),i=new O({color:this.colors.defended,toneMapped:!1}),o=new K,a=new S(s,i),n=new S(s,i);return n.rotation.z=Math.PI/2,o.add(a,n),o.position.set(t[0]+.8,t[1]+.4,t[2]-.5),o.name=`patched-${e}`,this._persistentMesh(o,"patch",(r,h)=>{o.rotation.y=h})}_domeItem(e){const t=this.layout.districts.find(o=>o.id===e);if(!t)return null;const s=Math.hypot(t.size[0],t.size[1])/2+1,i=new S(new Le(s,64,32,0,Math.PI*2,0,Math.PI/2),qt(this.colors.defended));return i.scale.y=.55,i.position.set(t.center[0],0,t.center[1]),i.name=`isolation-dome-${e}`,i.renderOrder=9,this._persistentMesh(i,"dome",(o,a)=>{i.material.uniforms.uTime.value=a})}_ensureDecoy(e){if(!this.layout.nodes[e.id])return;const t=`decoy:${e.id}`;this.persistent.has(t)||this.persistent.set(t,this._decoyItem(e.id))}_decoyItem(e){var n;const t=this.hostsById[e],s=(n=this.layout.nodes[e])==null?void 0:n.position;if(!t||!s)return null;const i=ve(t.type,"high"),o=new S(i,Qt(this.colors.defended));o.position.set(s[0],s[1],s[2]),o.name=`decoy-${e}`,o.userData={kind:"decoy",id:e};const a=this._label(`<b>${ue(t.name)}</b><span>honeypot</span>`,"rng-label rng-label-twin",{kind:"host",id:e});return a.position.set(0,2.4,0),o.add(a),this._persistentMesh(o,"decoy",(r,h)=>{o.material.uniforms.uTime.value=h})}setForecastOverride(e){var t;this.forecastOverride=e,this._syncForecast(e||((t=this.session)==null?void 0:t.forecast))}_syncForecast(e){const t=e?`${e.forecast_id}:${e.status}`:null;if(this._forecastKey===t||(this._forecastKey=t,this.forecastGroup&&(this.forecastGroup.traverse(o=>{var a,n;o.isCSS2DObject&&o.element.remove(),(a=o.geometry)==null||a.dispose(),(n=o.material)==null||n.dispose()}),this.forecastGroup.removeFromParent(),this.forecastGroup=null),!e||e.status!=="pending"&&!this.forecastOverride))return;const s=this.nodePosition(e.from_host,1);if(!s)return;const i=new K;i.name=`forecast-${e.forecast_id}`,this.cones=[];for(const o of e.targets||[]){const a=this.nodePosition(o.host_id,1);if(!a)continue;const n=new T(s[0],s[1]+.6,s[2]),r=new T(a[0],a[1]+.3,a[2]),h=n.distanceTo(r),c=new et(.12,.35+1.1*o.confidence,h,32,1,!0),d=Mi(this.colors.predicted);d.uniforms.uConfidence.value=o.confidence;const f=new S(c,d);f.position.copy(n).add(r).multiplyScalar(.5),f.quaternion.setFromUnitVectors(new T(0,1,0),n.clone().sub(r).normalize()),f.renderOrder=7,i.add(f),this.cones.push(f);const p=new S(new fe(1.1,.05+.08*o.confidence,6,48),new O({color:this.colors.predicted,transparent:!0,opacity:.4+o.confidence*.6,toneMapped:!1}));p.rotation.x=Math.PI/2,p.position.set(a[0],a[1]+.2,a[2]),i.add(p);const u=this.hostsById[o.host_id],m=this._label(`<b>${Math.round(o.confidence*100)}%</b><span>#${o.rank} ${ue((u==null?void 0:u.name)||o.host_id)}</span>`,`rng-label rng-label-forecast rank-${o.rank}`,{kind:"host",id:o.host_id});m.position.set(a[0],a[1]+2.4,a[2]),i.add(m)}this.forecastGroup=i,this.forecastBorn=this.time,this.dynamic.add(i)}pointsFor(e){const t=(e.path||[]).filter(o=>this.layout.nodes[o]),s=e.links||[],i=[];for(let o=0;o<t.length-1;o+=1){const a=t[o],n=t[o+1],r=s.find(d=>{const f=this.linkPaths.get(d);return f&&(f.a===a&&f.b===n||f.a===n&&f.b===a)}),h=r?this.linkPaths.get(r):null;let c;h?(c=h.path.sample(10),h.a!==a&&c.reverse()):c=Kt(this.nodePosition(a,.6),this.nodePosition(n,.6),.2,4),i.length&&c.shift(),i.push(...c)}return i}playEvent(e){for(const t of po(e)){const s=t.at?this.nodePosition(t.at,1):null;switch(t.type){case"trail":this.effects.trail(this.pointsFor(t),{color:t.color,speed:t.speed,thin:t.thin,result:t.result});break;case"impact":s&&(this.effects.burst(s,{count:70}),this.engine.pulseAberration(1));break;case"shockwave":s&&this.effects.shockwave(s,{color:t.color});break;case"shield-hit":t.at&&this.hitShield(t.at),s&&this.effects.burst(s,{kind:W.shield,count:40});break;case"twin-hit":t.at&&this.glitchTwin(t.at),s&&this.effects.shockwave([s[0],0,s[2]],{color:"shadow",size:4});break;case"alert":s&&this.effects.shockwave(s,{color:"detected",size:3.5,duration:1.4});break;case"fizzle":s&&this.effects.burst(s,{count:12,speed:1.5});break;case"scan":s&&this.effects.scan(s);break;case"packet":this.effects.packet(this.pointsFor(t),{encrypted:t.encrypted,tampered:t.tampered});break;case"exfil":this.effects.exfil(this.pointsFor(t),{megabytes:t.megabytes});break;case"image":this.effects.image(this.pointsFor(t),{detected:t.detected});break;case"anchor":s&&this.effects.rings(s,{color:"happened",count:2});break;case"shield":s&&this.effects.burst(s,{kind:W.shield,count:60,speed:3});break;case"twin":s&&this.effects.rings(s,{color:"shadow"});break;case"cut":(t.links||[]).forEach(i=>{const o=this.linkPaths.get(i);o&&this.effects.burst(o.path.point(.5),{count:40,kind:W.spark})});break;case"dome":this.engine.pulseAberration(.6);break;case"rotate":(t.links||[]).slice(0,12).forEach(i=>{const o=this.linkPaths.get(i);o&&this.effects.packet(o.path.sample(12),{encrypted:!0})});break;case"patch":s&&this.effects.rings(s,{color:"defended"});break;case"decoy":this.engine.emit("needs-network",t.at);break;case"inspect":s&&this.effects.rings(s,{color:"defended",count:2});break;case"forecast":break;case"forecast-resolve":s&&this.effects.shockwave(s,{color:t.hit?"predicted":"muted",size:5});break;case"focus":this.engine.emit("focus",t.at);break;case"outcome":this.engine.pulseAberration(1);break}}}setSelection(e){var s,i;if(this.selection=e,!this.selectionRing)return;const t=(e==null?void 0:e.kind)==="host"?this.nodePosition(e.id,0):(e==null?void 0:e.kind)==="infra"?(i=(s=this.layout)==null?void 0:s.nodes[e.id])==null?void 0:i.position:null;this.selectionRing.visible=!!t,t&&this.selectionRing.position.set(t[0],t[1]+.12,t[2]),t?(this.spot.position.set(t[0]+2,t[1]+14,t[2]+2),this.spot.target.position.set(t[0],t[1],t[2]),this.spot.intensity=70):this.spot.intensity=0,this.session&&this.sync(this.session)}setHover(e){const t=this.hover?`${this.hover.kind}:${this.hover.id}`:null,s=e?`${e.kind}:${e.id}`:null;t!==s&&(this.hover=e,this.session&&this.sync(this.session))}_refreshLabels(){var i,o,a,n;if(!this.layout)return;const e=this.session,t=new Set;if(e){for(const[r,h]of Object.entries(e.hosts||{}))(h.state!=="normal"||h.decoy)&&t.add(r);for(const r of((i=e.forecast)==null?void 0:i.targets)||[])t.add(r.host_id)}(o=this.network)!=null&&o.crown_jewel&&t.add(this.network.crown_jewel);for(const r of((a=this.network)==null?void 0:a.entry_points)||[])t.add(r);const s=r=>{var h,c;return((h=this.selection)==null?void 0:h.kind)==="host"&&this.selection.id===r||((c=this.hover)==null?void 0:c.kind)==="host"&&this.hover.id===r||this.labelMode==="all"?!0:this.labelMode==="important"?t.has(r):!1};for(const r of this.network.hosts){if(r.decoy)continue;const h=`host:${r.id}`,c=s(r.id);let d=this.labels.get(h);if(c&&!d){d=this._label("","rng-label rng-label-host",{kind:"host",id:r.id});const f=this.nodePosition(r.id,1);d.position.set(f[0],f[1]+.55,f[2]),this.dynamic.add(d),this.labels.set(h,d),d.userData.state=null}if(d){d.visible=c;const f=(n=e==null?void 0:e.hosts)==null?void 0:n[r.id],p=f?f.state:"normal",u=[r.crown_jewel?"crown jewel":null,f!=null&&f.detected?"detected":null,f!=null&&f.persistence?"persistent":null].filter(Boolean),m=`${p}|${u.join(",")}`;d.userData.state!==m&&(d.userData.state=m,d.element.className=`rng-label rng-label-host state-${p}`,d.element.innerHTML=`<b>${ue(r.name)}</b><span>${ue(p)}${u.length?" · "+ue(u.join(" · ")):""}</span>`)}}}setInstancing(e){this.instancing===e||!this.network||(this.instancing=e,this.rebuild())}setMaterialModel(e){this.materialModel===e||!this.network||(this.materialModel=e,this.rebuild())}rebuild(){const e=this.network,t=this.session,s=this.selection;this.build(e),t&&this.sync(t),this.setSelection(s),this.applyDebugView(this.debugView||"lit"),this.showBounds&&this.setShowBounds(!0),this.engine.emit("rebuilt")}applyDebugView(e){var i,o;this.debugView=e;const t=[];(i=this.hostLayer)==null||i.meshes.forEach(a=>t.push(a.material)),(o=this.hostLayer)==null||o.individual.forEach(a=>t.push(a.material));for(const a of t){const n=a.userData.base;n&&(a.isMeshPhongMaterial&&a.specular.copy(e==="diffuse-only"?new z(0,0,0):n.specular),a.isMeshStandardMaterial&&(a.metalness=e==="diffuse-only"||e==="specular-only"?0:n.metalness,a.roughness=e==="diffuse-only"?1:e==="specular-only"?.22:n.roughness,a.envMapIntensity=e==="diffuse-only"?0:.9),a.userData.specOnly=e==="specular-only",a.color.copy(e==="specular-only"?new z(0,0,0):n.color),a.needsUpdate=!0)}const s=e!=="ambient-only";this.keyLight.visible=s,this.rimLight.visible=s,this.breachLights.forEach(a=>{a.visible=s}),this.spot.visible=s,this.ambient.intensity=e==="ambient-only"?1.8:e==="specular-only"?0:.9,this.engine.scene.environment=e==="diffuse-only"||e==="ambient-only"?null:this.envMap,this.session&&this.sync(this.session)}setShowBounds(e){var o,a,n;if(this.showBounds=e,(o=this.boundsLines)==null||o.removeFromParent(),(a=this.boundsLines)==null||a.geometry.dispose(),(n=this.boundsLines)==null||n.material.dispose(),this.boundsLines=null,!e||!this.layout)return;const t=[],s=new ii;for(const r of this.network.hosts){const h=this.layout.nodes[r.id];if(!h)continue;const c=ve(r.type,"high");s.copy(c.boundingBox).translate(new T(...h.position));const{min:d,max:f}=s,p=[[d.x,d.y,d.z],[f.x,d.y,d.z],[f.x,f.y,d.z],[d.x,f.y,d.z],[d.x,d.y,f.z],[f.x,d.y,f.z],[f.x,f.y,f.z],[d.x,f.y,f.z]],u=[[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];for(const[m,v]of u)t.push(...p[m],...p[v])}const i=new we;i.setAttribute("position",new Vt(t,3)),this.boundsLines=new Pt(i,new At({color:this.colors.detected,toneMapped:!1})),this.boundsLines.name="bounding-volumes",this.dynamic.add(this.boundsLines)}modelMatrixOf(e){var o,a,n;const t=(o=this.hostLayer)==null?void 0:o.entries[e];if(!t){const r=(a=this.layout)==null?void 0:a.nodes[e];return r?new I().makeTranslation(...r.position):null}if(!this.instancing)return((n=t.mesh)==null?void 0:n.matrixWorld.clone())||null;const s=this.hostLayer.meshes.find(r=>r.userData.type===t.type&&r.userData.lod===t.lod),i=new I;return s==null||s.getMatrixAt(t.index,i),i}update(e,t){var s,i,o,a,n,r;this.time=t,this.sky.material.uniforms.uTime.value=t,this.conduits&&(this.conduits.material.uniforms.uTime.value=t),(o=(i=(s=this.ground)==null?void 0:s.material)==null?void 0:i.uniforms)!=null&&o.uTime&&(this.ground.material.uniforms.uTime.value=t);for(const h of this.persistent.values())(a=h==null?void 0:h.update)==null||a.call(h,e,t);this.effects.update(e),this.particles.update(e);for(const h of this.infraMeshes||[])h.userData.spin&&(h.userData.spin.rotation.y=t*.08);if((n=this.attackerToken)!=null&&n.visible&&this.attackerTarget){const h=this.attackerToken.position;h.lerp(new T(...this.attackerTarget),1-Math.pow(.05,e)),h.y=this.attackerTarget[1]+Math.sin(t*2.4)*.18,this.attackerToken.rotation.y=t*2}if((r=this.selectionRing)!=null&&r.visible&&(this.selectionRing.rotation.y=t*.8),this.cones){const h=Math.min(1,(t-(this.forecastBorn||0))/(this.engine.reducedMotion?.01:.9));this.cones.forEach(c=>{c.material.uniforms.uTime.value=t,c.material.uniforms.uReveal.value=h})}this._lodTimer+=e,this._lodTimer>.25&&(this._lodTimer=0,this._updateLod()),this._updateHeat()}_updateLod(){if(!this.hostLayer||!this.instancing)return;const e=this.engine.camera.position,t=this.engine.quality.lodNear,s=new I;let i=0,o=0;const a=new Set;for(const n of Object.values(this.hostLayer.entries)){const h=Math.hypot(e.x-n.position[0],e.y-n.position[1],e.z-n.position[2])<t?"high":"low";if(h==="high"?i+=1:o+=1,h!==n.lod){n.lod=h,a.add(n.type);for(const c of this.hostLayer.meshes)c.userData.type===n.type&&(s.makeTranslation(n.position[0],n.position[1],n.position[2]),c.setMatrixAt(n.index,c.userData.lod===h?s:Tt))}}for(const n of this.hostLayer.meshes)a.has(n.userData.type)&&(n.instanceMatrix.needsUpdate=!0);this.lodCounts={high:i,low:o},a.size&&this.debugView==="lod"&&this.session&&this.sync(this.session)}_updateHeat(){var t;const e=[];if(this.engine.quality.heat&&((t=this.burning)!=null&&t.length)){const{w:s,h:i}=this.engine._size||{w:1,h:1};for(const o of this.burning.slice(-8)){const a=this.nodePosition(o,1),n=this.engine.project([a[0],a[1]+.6,a[2]]);if(!n.visible)continue;const r=this.engine.camera.position.distanceTo(new T(...a));e.push([n.x/s,1-n.y/i,Math.min(.12,2.2/Math.max(r,1))])}}this.engine.heatSources=e}dispose(){var e,t,s,i,o;this.clearNetwork(),this.effects.dispose(),this.particles.dispose(),this.particles.points.removeFromParent(),(e=this.envMap)==null||e.dispose(),(t=this.linkTexture)==null||t.dispose(),(s=this.ground)==null||s.removeFromParent(),(o=(i=this.ground)==null?void 0:i.dispose)==null||o.call(i),this.root.removeFromParent()}}function Dt(l,e,t){const s=new oi,i=-l/2,o=-e/2;return s.moveTo(i+t,o),s.lineTo(i+l-t,o),s.quadraticCurveTo(i+l,o,i+l,o+t),s.lineTo(i+l,o+e-t),s.quadraticCurveTo(i+l,o+e,i+l-t,o+e),s.lineTo(i+t,o+e),s.quadraticCurveTo(i,o+e,i,o+e-t),s.lineTo(i,o+t),s.quadraticCurveTo(i,o,i+t,o),s}function xo(l){let e=0,t=0;for(const r of l)e+=r.attributes.position.count,t+=r.index.count;const s=new we,i=["position","normal","aLink","aU","aLen"];for(const r of i){const h=l[0].attributes[r].itemSize,c=new Float32Array(e*h);let d=0;for(const f of l)c.set(f.attributes[r].array,d),d+=f.attributes[r].array.length;s.setAttribute(r,new F(c,h))}const o=new Uint32Array(t);let a=0,n=0;for(const r of l){const h=r.index.array;for(let c=0;c<h.length;c+=1)o[a+c]=h[c]+n;a+=h.length,n+=r.attributes.position.count}return s.setIndex(new F(o,1)),s.computeBoundingSphere(),s}function ue(l){return String(l??"").replace(/[&<>"']/g,e=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[e])}export{yi as C,Ui as D,So as E,W as K,Do as P,Zt as Q,Po as W,Kt as a,_i as b,ye as c,ji as d,Vi as e,_t as f,oo as g,ve as h,Mo as i,Co as j,To as k,ko as l,ho as r,qt as s,Eo as t,_o as w};
