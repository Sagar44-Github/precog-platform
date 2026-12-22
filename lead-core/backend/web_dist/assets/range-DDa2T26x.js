import{C as z,d as B,ds as W,H as K,dt as H,S as L,V as D,bF as wt,f as U,c as F,aH as Hs,av as Ws,aC as Ks,N as vt,bC as pe,cr as Es,aL as ss,aM as is,bs as Qs,bt as qs,aK as Zs,l as Zt,as as Xs,aq as As,b0 as os,cY as gt,du as Ps,dv as Ys,dw as Js,a1 as ei,aS as ti,ae as si,af as ii,ag as oi,ah as Xt,ai as ni,aj as zs,dx as ai,dy as Ve,bG as ri,a2 as Yt,D as De,dj as li,k as yt,F as ci,K as Kt,aI as hi,dz as ui,b as _,g as _e,dA as di,aV as fi,j as ns,p as q,q as st,dB as as,Q as it,R as mi,P as pi,n as rs,B as bt,M as V,i as Rs,I as Ge,s as vi,r as ge,t as I,aR as gi,d8 as Ls,dr as yi,a as xi,y as Qt,e as dt,T as ve,h as je,G as X,dC as wi,O as qt,dn as ft,dp as bi,x as mt,dD as Mi,dE as _i,ac as Si,a8 as ls,aa as Di,cw as Ti,cC as Bt,dF as cs,dl as ki,co as Ci,z as Ei,m as Ai,u as Pi,dG as zi,dH as Ri}from"./three.module-MU-_5VOv.js";import{P as Ze,C as J,F as Xe,E as Li,R as Ui,S as Gt,O as Fi}from"./RenderPass-saWRqo2b.js";const Oi={uniforms:{tDiffuse:{value:null},luminosityThreshold:{value:1},smoothWidth:{value:1},defaultColor:{value:new z(0)},defaultOpacity:{value:0}},vertexShader:`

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

		}`};class Te extends Ze{constructor(e,t=1,s,i){super(),this.strength=t,this.radius=s,this.threshold=i,this.resolution=e!==void 0?new B(e.x,e.y):new B(256,256),this.clearColor=new z(0,0,0),this.needsSwap=!1,this.renderTargetsHorizontal=[],this.renderTargetsVertical=[],this.nMips=5;let o=Math.round(this.resolution.x/2),n=Math.round(this.resolution.y/2);this.renderTargetBright=new W(o,n,{type:K,depthBuffer:!1}),this.renderTargetBright.texture.name="UnrealBloomPass.bright",this.renderTargetBright.texture.generateMipmaps=!1;for(let c=0;c<this.nMips;c++){const d=new W(o,n,{type:K,depthBuffer:!1});d.texture.name="UnrealBloomPass.h"+c,d.texture.generateMipmaps=!1,this.renderTargetsHorizontal.push(d);const f=new W(o,n,{type:K,depthBuffer:!1});f.texture.name="UnrealBloomPass.v"+c,f.texture.generateMipmaps=!1,this.renderTargetsVertical.push(f),o=Math.round(o/2),n=Math.round(n/2)}const a=Oi;this.highPassUniforms=H.clone(a.uniforms),this.highPassUniforms.luminosityThreshold.value=i,this.highPassUniforms.smoothWidth.value=.01,this.materialHighPassFilter=new L({uniforms:this.highPassUniforms,vertexShader:a.vertexShader,fragmentShader:a.fragmentShader}),this.separableBlurMaterials=[];const l=[6,10,14,18,22];o=Math.round(this.resolution.x/2),n=Math.round(this.resolution.y/2);for(let c=0;c<this.nMips;c++)this.separableBlurMaterials.push(this._getSeparableBlurMaterial(l[c])),this.separableBlurMaterials[c].uniforms.invSize.value=new B(1/o,1/n),o=Math.round(o/2),n=Math.round(n/2);this.compositeMaterial=this._getCompositeMaterial(this.nMips),this.compositeMaterial.uniforms.blurTexture1.value=this.renderTargetsVertical[0].texture,this.compositeMaterial.uniforms.blurTexture2.value=this.renderTargetsVertical[1].texture,this.compositeMaterial.uniforms.blurTexture3.value=this.renderTargetsVertical[2].texture,this.compositeMaterial.uniforms.blurTexture4.value=this.renderTargetsVertical[3].texture,this.compositeMaterial.uniforms.blurTexture5.value=this.renderTargetsVertical[4].texture,this.compositeMaterial.uniforms.bloomStrength.value=t,this.compositeMaterial.uniforms.bloomRadius.value=.1;const h=[1,.8,.6,.4,.2];this.compositeMaterial.uniforms.bloomFactors.value=h,this.bloomTintColors=[new D(1,1,1),new D(1,1,1),new D(1,1,1),new D(1,1,1),new D(1,1,1)],this.compositeMaterial.uniforms.bloomTintColors.value=this.bloomTintColors,this.copyUniforms=H.clone(J.uniforms),this.blendMaterial=new L({uniforms:this.copyUniforms,vertexShader:J.vertexShader,fragmentShader:J.fragmentShader,premultipliedAlpha:!0,blending:wt,depthTest:!1,depthWrite:!1,transparent:!0}),this._oldClearColor=new z,this._oldClearAlpha=1,this._basic=new U,this._fsQuad=new Xe(null)}dispose(){for(let e=0;e<this.renderTargetsHorizontal.length;e++)this.renderTargetsHorizontal[e].dispose();for(let e=0;e<this.renderTargetsVertical.length;e++)this.renderTargetsVertical[e].dispose();this.renderTargetBright.dispose();for(let e=0;e<this.separableBlurMaterials.length;e++)this.separableBlurMaterials[e].dispose();this.compositeMaterial.dispose(),this.blendMaterial.dispose(),this._basic.dispose(),this._fsQuad.dispose()}setSize(e,t){let s=Math.round(e/2),i=Math.round(t/2);this.renderTargetBright.setSize(s,i);for(let o=0;o<this.nMips;o++)this.renderTargetsHorizontal[o].setSize(s,i),this.renderTargetsVertical[o].setSize(s,i),this.separableBlurMaterials[o].uniforms.invSize.value=new B(1/s,1/i),s=Math.round(s/2),i=Math.round(i/2)}render(e,t,s,i,o){e.getClearColor(this._oldClearColor),this._oldClearAlpha=e.getClearAlpha();const n=e.autoClear;e.autoClear=!1,e.setClearColor(this.clearColor,0),o&&e.state.buffers.stencil.setTest(!1),this.renderToScreen&&(this._fsQuad.material=this._basic,this._basic.map=s.texture,e.setRenderTarget(null),e.clear(),this._fsQuad.render(e)),this.highPassUniforms.tDiffuse.value=s.texture,this.highPassUniforms.luminosityThreshold.value=this.threshold,this._fsQuad.material=this.materialHighPassFilter,e.setRenderTarget(this.renderTargetBright),e.clear(),this._fsQuad.render(e);let a=this.renderTargetBright;for(let l=0;l<this.nMips;l++)this._fsQuad.material=this.separableBlurMaterials[l],this.separableBlurMaterials[l].uniforms.colorTexture.value=a.texture,this.separableBlurMaterials[l].uniforms.direction.value=Te.BlurDirectionX,e.setRenderTarget(this.renderTargetsHorizontal[l]),e.clear(),this._fsQuad.render(e),this.separableBlurMaterials[l].uniforms.colorTexture.value=this.renderTargetsHorizontal[l].texture,this.separableBlurMaterials[l].uniforms.direction.value=Te.BlurDirectionY,e.setRenderTarget(this.renderTargetsVertical[l]),e.clear(),this._fsQuad.render(e),a=this.renderTargetsVertical[l];this._fsQuad.material=this.compositeMaterial,this.compositeMaterial.uniforms.bloomStrength.value=this.strength,this.compositeMaterial.uniforms.bloomRadius.value=this.radius,this.compositeMaterial.uniforms.bloomTintColors.value=this.bloomTintColors,e.setRenderTarget(this.renderTargetsHorizontal[0]),e.clear(),this._fsQuad.render(e),this._fsQuad.material=this.blendMaterial,this.copyUniforms.tDiffuse.value=this.renderTargetsHorizontal[0].texture,o&&e.state.buffers.stencil.setTest(!0),this.renderToScreen?(e.setRenderTarget(null),this._fsQuad.render(e)):(e.setRenderTarget(s),this._fsQuad.render(e)),e.setClearColor(this._oldClearColor,this._oldClearAlpha),e.autoClear=n}_getSeparableBlurMaterial(e){const t=[],s=e/3;for(let n=0;n<e;n++)t.push(.39894*Math.exp(-.5*n*n/(s*s))/s);const i=[],o=[];for(let n=1;n<e;n+=2){const a=t[n],l=n+1<e?t[n+1]:0,h=a+l;i.push((n*a+(n+1)*l)/h),o.push(h)}return new L({defines:{KERNEL_PAIRS:i.length},uniforms:{colorTexture:{value:null},invSize:{value:new B(.5,.5)},direction:{value:new B(.5,.5)},centerWeight:{value:t[0]},gaussianOffsets:{value:i},gaussianWeights:{value:o}},vertexShader:`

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

				}`})}_getCompositeMaterial(e){return new L({defines:{NUM_MIPS:e},uniforms:{blurTexture1:{value:null},blurTexture2:{value:null},blurTexture3:{value:null},blurTexture4:{value:null},blurTexture5:{value:null},bloomStrength:{value:1},bloomFactors:{value:null},bloomTintColors:{value:null},bloomRadius:{value:0}},vertexShader:`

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

				}`})}}Te.BlurDirectionX=new B(1,0);Te.BlurDirectionY=new B(0,1);class Ii{constructor(e=Math){this.grad3=[[1,1,0],[-1,1,0],[1,-1,0],[-1,-1,0],[1,0,1],[-1,0,1],[1,0,-1],[-1,0,-1],[0,1,1],[0,-1,1],[0,1,-1],[0,-1,-1]],this.grad4=[[0,1,1,1],[0,1,1,-1],[0,1,-1,1],[0,1,-1,-1],[0,-1,1,1],[0,-1,1,-1],[0,-1,-1,1],[0,-1,-1,-1],[1,0,1,1],[1,0,1,-1],[1,0,-1,1],[1,0,-1,-1],[-1,0,1,1],[-1,0,1,-1],[-1,0,-1,1],[-1,0,-1,-1],[1,1,0,1],[1,1,0,-1],[1,-1,0,1],[1,-1,0,-1],[-1,1,0,1],[-1,1,0,-1],[-1,-1,0,1],[-1,-1,0,-1],[1,1,1,0],[1,1,-1,0],[1,-1,1,0],[1,-1,-1,0],[-1,1,1,0],[-1,1,-1,0],[-1,-1,1,0],[-1,-1,-1,0]],this.p=[];for(let t=0;t<256;t++)this.p[t]=Math.floor(e.random()*256);this.perm=[];for(let t=0;t<512;t++)this.perm[t]=this.p[t&255];this.simplex=[[0,1,2,3],[0,1,3,2],[0,0,0,0],[0,2,3,1],[0,0,0,0],[0,0,0,0],[0,0,0,0],[1,2,3,0],[0,2,1,3],[0,0,0,0],[0,3,1,2],[0,3,2,1],[0,0,0,0],[0,0,0,0],[0,0,0,0],[1,3,2,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[1,2,0,3],[0,0,0,0],[1,3,0,2],[0,0,0,0],[0,0,0,0],[0,0,0,0],[2,3,0,1],[2,3,1,0],[1,0,2,3],[1,0,3,2],[0,0,0,0],[0,0,0,0],[0,0,0,0],[2,0,3,1],[0,0,0,0],[2,1,3,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[2,0,1,3],[0,0,0,0],[0,0,0,0],[0,0,0,0],[3,0,1,2],[3,0,2,1],[0,0,0,0],[3,1,2,0],[2,1,0,3],[0,0,0,0],[0,0,0,0],[0,0,0,0],[3,1,0,2],[0,0,0,0],[3,2,0,1],[3,2,1,0]]}noise(e,t){let s,i,o;const n=.5*(Math.sqrt(3)-1),a=(e+t)*n,l=Math.floor(e+a),h=Math.floor(t+a),c=(3-Math.sqrt(3))/6,d=(l+h)*c,f=l-d,v=h-d,u=e-f,m=t-v;let p,g;u>m?(p=1,g=0):(p=0,g=1);const y=u-p+c,w=m-g+c,x=u-1+2*c,b=m-1+2*c,C=l&255,k=h&255,A=this.perm[C+this.perm[k]]%12,E=this.perm[C+p+this.perm[k+g]]%12,S=this.perm[C+1+this.perm[k+1]]%12;let P=.5-u*u-m*m;P<0?s=0:(P*=P,s=P*P*this._dot(this.grad3[A],u,m));let T=.5-y*y-w*w;T<0?i=0:(T*=T,i=T*T*this._dot(this.grad3[E],y,w));let G=.5-x*x-b*b;return G<0?o=0:(G*=G,o=G*G*this._dot(this.grad3[S],x,b)),70*(s+i+o)}noise3d(e,t,s){let i,o,n,a;const h=(e+t+s)*.3333333333333333,c=Math.floor(e+h),d=Math.floor(t+h),f=Math.floor(s+h),v=1/6,u=(c+d+f)*v,m=c-u,p=d-u,g=f-u,y=e-m,w=t-p,x=s-g;let b,C,k,A,E,S;y>=w?w>=x?(b=1,C=0,k=0,A=1,E=1,S=0):y>=x?(b=1,C=0,k=0,A=1,E=0,S=1):(b=0,C=0,k=1,A=1,E=0,S=1):w<x?(b=0,C=0,k=1,A=0,E=1,S=1):y<x?(b=0,C=1,k=0,A=0,E=1,S=1):(b=0,C=1,k=0,A=1,E=1,S=0);const P=y-b+v,T=w-C+v,G=x-k+v,ce=y-A+2*v,he=w-E+2*v,te=x-S+2*v,ke=y-1+3*v,Ce=w-1+3*v,O=x-1+3*v,ue=c&255,de=d&255,fe=f&255,Ye=this.perm[ue+this.perm[de+this.perm[fe]]]%12,Je=this.perm[ue+b+this.perm[de+C+this.perm[fe+k]]]%12,et=this.perm[ue+A+this.perm[de+E+this.perm[fe+S]]]%12,tt=this.perm[ue+1+this.perm[de+1+this.perm[fe+1]]]%12;let se=.6-y*y-w*w-x*x;se<0?i=0:(se*=se,i=se*se*this._dot3(this.grad3[Ye],y,w,x));let ie=.6-P*P-T*T-G*G;ie<0?o=0:(ie*=ie,o=ie*ie*this._dot3(this.grad3[Je],P,T,G));let oe=.6-ce*ce-he*he-te*te;oe<0?n=0:(oe*=oe,n=oe*oe*this._dot3(this.grad3[et],ce,he,te));let ne=.6-ke*ke-Ce*Ce-O*O;return ne<0?a=0:(ne*=ne,a=ne*ne*this._dot3(this.grad3[tt],ke,Ce,O)),32*(i+o+n+a)}noise4d(e,t,s,i){const o=this.grad4,n=this.simplex,a=this.perm,l=(Math.sqrt(5)-1)/4,h=(5-Math.sqrt(5))/20;let c,d,f,v,u;const m=(e+t+s+i)*l,p=Math.floor(e+m),g=Math.floor(t+m),y=Math.floor(s+m),w=Math.floor(i+m),x=(p+g+y+w)*h,b=p-x,C=g-x,k=y-x,A=w-x,E=e-b,S=t-C,P=s-k,T=i-A,G=E>S?32:0,ce=E>P?16:0,he=S>P?8:0,te=E>T?4:0,ke=S>T?2:0,Ce=P>T?1:0,O=G+ce+he+te+ke+Ce,ue=n[O][0]>=3?1:0,de=n[O][1]>=3?1:0,fe=n[O][2]>=3?1:0,Ye=n[O][3]>=3?1:0,Je=n[O][0]>=2?1:0,et=n[O][1]>=2?1:0,tt=n[O][2]>=2?1:0,se=n[O][3]>=2?1:0,ie=n[O][0]>=1?1:0,oe=n[O][1]>=1?1:0,ne=n[O][2]>=1?1:0,ts=n[O][3]>=1?1:0,St=E-ue+h,Dt=S-de+h,Tt=P-fe+h,kt=T-Ye+h,Ct=E-Je+2*h,Et=S-et+2*h,At=P-tt+2*h,Pt=T-se+2*h,zt=E-ie+3*h,Rt=S-oe+3*h,Lt=P-ne+3*h,Ut=T-ts+3*h,Ft=E-1+4*h,Ot=S-1+4*h,It=P-1+4*h,Nt=T-1+4*h,Ee=p&255,Ae=g&255,Pe=y&255,ze=w&255,Bs=a[Ee+a[Ae+a[Pe+a[ze]]]]%32,Gs=a[Ee+ue+a[Ae+de+a[Pe+fe+a[ze+Ye]]]]%32,js=a[Ee+Je+a[Ae+et+a[Pe+tt+a[ze+se]]]]%32,Vs=a[Ee+ie+a[Ae+oe+a[Pe+ne+a[ze+ts]]]]%32,$s=a[Ee+1+a[Ae+1+a[Pe+1+a[ze+1]]]]%32;let Re=.6-E*E-S*S-P*P-T*T;Re<0?c=0:(Re*=Re,c=Re*Re*this._dot4(o[Bs],E,S,P,T));let Le=.6-St*St-Dt*Dt-Tt*Tt-kt*kt;Le<0?d=0:(Le*=Le,d=Le*Le*this._dot4(o[Gs],St,Dt,Tt,kt));let Ue=.6-Ct*Ct-Et*Et-At*At-Pt*Pt;Ue<0?f=0:(Ue*=Ue,f=Ue*Ue*this._dot4(o[js],Ct,Et,At,Pt));let Fe=.6-zt*zt-Rt*Rt-Lt*Lt-Ut*Ut;Fe<0?v=0:(Fe*=Fe,v=Fe*Fe*this._dot4(o[Vs],zt,Rt,Lt,Ut));let Oe=.6-Ft*Ft-Ot*Ot-It*It-Nt*Nt;return Oe<0?u=0:(Oe*=Oe,u=Oe*Oe*this._dot4(o[$s],Ft,Ot,It,Nt)),27*(c+d+f+v+u)}_dot(e,t,s){return e[0]*t+e[1]*s}_dot3(e,t,s,i){return e[0]*t+e[1]*s+e[2]*i}_dot4(e,t,s,i,o){return e[0]*t+e[1]*s+e[2]*i+e[3]*o}}const ot={defines:{PERSPECTIVE_CAMERA:1,KERNEL_SIZE:32},uniforms:{tNormal:{value:null},tDepth:{value:null},tNoise:{value:null},kernel:{value:null},cameraNear:{value:null},cameraFar:{value:null},resolution:{value:new B},cameraProjectionMatrix:{value:new F},cameraInverseProjectionMatrix:{value:new F},kernelRadius:{value:8},minDistance:{value:.005},maxDistance:{value:.05}},vertexShader:`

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

		}`},nt={defines:{PERSPECTIVE_CAMERA:1},uniforms:{tDepth:{value:null},cameraNear:{value:null},cameraFar:{value:null}},vertexShader:`varying vec2 vUv;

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

		}`},at={uniforms:{tDiffuse:{value:null},resolution:{value:new B}},vertexShader:`varying vec2 vUv;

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

		}`};class re extends Ze{constructor(e,t,s=512,i=512,o=32){super(),this.width=s,this.height=i,this.clear=!0,this.needsSwap=!1,this.camera=t,this.scene=e,this.kernelRadius=8,this.kernel=[],this.noiseTexture=null,this.output=0,this.minDistance=.005,this.maxDistance=.1,this._visibilityCache=[],this._generateSampleKernel(o),this._generateRandomKernelRotations();const n=new Hs;n.format=Ws,n.type=Ks,this.normalRenderTarget=new W(this.width,this.height,{minFilter:vt,magFilter:vt,type:K,depthTexture:n}),this.ssaoRenderTarget=new W(this.width,this.height,{type:K,depthBuffer:!1}),this.blurRenderTarget=this.ssaoRenderTarget.clone(),this.ssaoMaterial=new L({defines:Object.assign({},ot.defines),uniforms:H.clone(ot.uniforms),vertexShader:ot.vertexShader,fragmentShader:ot.fragmentShader,blending:pe}),this.ssaoMaterial.defines.KERNEL_SIZE=o,this.ssaoMaterial.uniforms.tNormal.value=this.normalRenderTarget.texture,this.ssaoMaterial.uniforms.tDepth.value=this.normalRenderTarget.depthTexture,this.ssaoMaterial.uniforms.tNoise.value=this.noiseTexture,this.ssaoMaterial.uniforms.kernel.value=this.kernel,this.ssaoMaterial.uniforms.cameraNear.value=this.camera.near,this.ssaoMaterial.uniforms.cameraFar.value=this.camera.far,this.ssaoMaterial.uniforms.resolution.value.set(this.width,this.height),this.ssaoMaterial.uniforms.cameraProjectionMatrix.value.copy(this.camera.projectionMatrix),this.ssaoMaterial.uniforms.cameraInverseProjectionMatrix.value.copy(this.camera.projectionMatrixInverse),this.normalMaterial=new Es,this.normalMaterial.blending=pe,this.blurMaterial=new L({defines:Object.assign({},at.defines),uniforms:H.clone(at.uniforms),vertexShader:at.vertexShader,fragmentShader:at.fragmentShader}),this.blurMaterial.uniforms.tDiffuse.value=this.ssaoRenderTarget.texture,this.blurMaterial.uniforms.resolution.value.set(this.width,this.height),this.depthRenderMaterial=new L({defines:Object.assign({},nt.defines),uniforms:H.clone(nt.uniforms),vertexShader:nt.vertexShader,fragmentShader:nt.fragmentShader,blending:pe}),this.depthRenderMaterial.uniforms.tDepth.value=this.normalRenderTarget.depthTexture,this.depthRenderMaterial.uniforms.cameraNear.value=this.camera.near,this.depthRenderMaterial.uniforms.cameraFar.value=this.camera.far,this.copyMaterial=new L({uniforms:H.clone(J.uniforms),vertexShader:J.vertexShader,fragmentShader:J.fragmentShader,transparent:!0,depthTest:!1,depthWrite:!1,blendSrc:qs,blendDst:is,blendEquation:ss,blendSrcAlpha:Qs,blendDstAlpha:is,blendEquationAlpha:ss}),this._fsQuad=new Xe(null),this._originalClearColor=new z}dispose(){this.normalRenderTarget.dispose(),this.ssaoRenderTarget.dispose(),this.blurRenderTarget.dispose(),this.normalMaterial.dispose(),this.blurMaterial.dispose(),this.copyMaterial.dispose(),this.depthRenderMaterial.dispose(),this._fsQuad.dispose()}render(e,t,s){switch(this._overrideVisibility(),this._renderOverride(e,this.normalMaterial,this.normalRenderTarget,7829503,1),this._restoreVisibility(),this.ssaoMaterial.uniforms.kernelRadius.value=this.kernelRadius,this.ssaoMaterial.uniforms.minDistance.value=this.minDistance,this.ssaoMaterial.uniforms.maxDistance.value=this.maxDistance,this._renderPass(e,this.ssaoMaterial,this.ssaoRenderTarget),this._renderPass(e,this.blurMaterial,this.blurRenderTarget),this.output){case re.OUTPUT.SSAO:this.copyMaterial.uniforms.tDiffuse.value=this.ssaoRenderTarget.texture,this.copyMaterial.blending=pe,this._renderPass(e,this.copyMaterial,this.renderToScreen?null:s);break;case re.OUTPUT.Blur:this.copyMaterial.uniforms.tDiffuse.value=this.blurRenderTarget.texture,this.copyMaterial.blending=pe,this._renderPass(e,this.copyMaterial,this.renderToScreen?null:s);break;case re.OUTPUT.Depth:this._renderPass(e,this.depthRenderMaterial,this.renderToScreen?null:s);break;case re.OUTPUT.Normal:this.copyMaterial.uniforms.tDiffuse.value=this.normalRenderTarget.texture,this.copyMaterial.blending=pe,this._renderPass(e,this.copyMaterial,this.renderToScreen?null:s);break;case re.OUTPUT.Default:this.copyMaterial.uniforms.tDiffuse.value=this.blurRenderTarget.texture,this.copyMaterial.blending=Zs,this._renderPass(e,this.copyMaterial,this.renderToScreen?null:s);break;default:console.warn("THREE.SSAOPass: Unknown output type.")}}setSize(e,t){this.width=e,this.height=t,this.ssaoRenderTarget.setSize(e,t),this.normalRenderTarget.setSize(e,t),this.blurRenderTarget.setSize(e,t),this.ssaoMaterial.uniforms.resolution.value.set(e,t),this.ssaoMaterial.uniforms.cameraProjectionMatrix.value.copy(this.camera.projectionMatrix),this.ssaoMaterial.uniforms.cameraInverseProjectionMatrix.value.copy(this.camera.projectionMatrixInverse),this.blurMaterial.uniforms.resolution.value.set(e,t)}_renderPass(e,t,s,i,o){e.getClearColor(this._originalClearColor);const n=e.getClearAlpha(),a=e.autoClear;e.setRenderTarget(s),e.autoClear=!1,i!=null&&(e.setClearColor(i),e.setClearAlpha(o||0),e.clear()),this._fsQuad.material=t,this._fsQuad.render(e),e.autoClear=a,e.setClearColor(this._originalClearColor),e.setClearAlpha(n)}_renderOverride(e,t,s,i,o){e.getClearColor(this._originalClearColor);const n=e.getClearAlpha(),a=e.autoClear;e.setRenderTarget(s),e.autoClear=!1,i=t.clearColor||i,o=t.clearAlpha||o,i!=null&&(e.setClearColor(i),e.setClearAlpha(o||0),e.clear()),this.scene.overrideMaterial=t,e.render(this.scene,this.camera),this.scene.overrideMaterial=null,e.autoClear=a,e.setClearColor(this._originalClearColor),e.setClearAlpha(n)}_generateSampleKernel(e){const t=this.kernel;for(let s=0;s<e;s++){const i=new D;i.x=Math.random()*2-1,i.y=Math.random()*2-1,i.z=Math.random(),i.normalize();let o=s/e;o=gt.lerp(.1,1,o*o),i.multiplyScalar(o),t.push(i)}}_generateRandomKernelRotations(){const s=new Ii,i=4*4,o=new Float32Array(i);for(let n=0;n<i;n++){const a=Math.random()*2-1,l=Math.random()*2-1,h=0;o[n]=s.noise3d(a,l,h)}this.noiseTexture=new Zt(o,4,4,Xs,As),this.noiseTexture.wrapS=os,this.noiseTexture.wrapT=os,this.noiseTexture.needsUpdate=!0}_overrideVisibility(){const e=this.scene,t=this._visibilityCache;e.traverse(function(s){(s.isPoints||s.isLine||s.isLine2)&&s.visible&&(s.visible=!1,t.push(s))})}_restoreVisibility(){const e=this._visibilityCache;for(let t=0;t<e.length;t++)e[t].visible=!0;e.length=0}}re.OUTPUT={Default:0,SSAO:1,Blur:2,Depth:3,Normal:4};const rt={defines:{DEPTH_PACKING:1,PERSPECTIVE_CAMERA:1},uniforms:{tColor:{value:null},tDepth:{value:null},focus:{value:1},aspect:{value:1},aperture:{value:.025},maxblur:{value:.01},nearClip:{value:1},farClip:{value:1e3}},vertexShader:`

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

		}`};class Ni extends Ze{constructor(e,t,s){super(),this.scene=e,this.camera=t;const i=s.focus!==void 0?s.focus:1,o=s.aperture!==void 0?s.aperture:.025,n=s.maxblur!==void 0?s.maxblur:1;this._renderTargetDepth=new W(1,1,{minFilter:vt,magFilter:vt,type:K}),this._renderTargetDepth.texture.name="BokehPass.depth",this._materialDepth=new Ps,this._materialDepth.depthPacking=Ys,this._materialDepth.blending=pe;const a=H.clone(rt.uniforms);a.tDepth.value=this._renderTargetDepth.texture,a.focus.value=i,a.aspect.value=t.aspect,a.aperture.value=o,a.maxblur.value=n,a.nearClip.value=t.near,a.farClip.value=t.far,this.materialBokeh=new L({defines:Object.assign({},rt.defines),uniforms:a,vertexShader:rt.vertexShader,fragmentShader:rt.fragmentShader}),this.uniforms=a,this._fsQuad=new Xe(this.materialBokeh),this._oldClearColor=new z}render(e,t,s){this.scene.overrideMaterial=this._materialDepth,e.getClearColor(this._oldClearColor);const i=e.getClearAlpha(),o=e.autoClear;e.autoClear=!1,e.setClearColor(16777215),e.setClearAlpha(1),e.setRenderTarget(this._renderTargetDepth),e.clear(),e.render(this.scene,this.camera),this.uniforms.tColor.value=s.texture,this.uniforms.nearClip.value=this.camera.near,this.uniforms.farClip.value=this.camera.far,this.renderToScreen?(e.setRenderTarget(null),this._fsQuad.render(e)):(e.setRenderTarget(t),e.clear(),this._fsQuad.render(e)),this.scene.overrideMaterial=null,e.setClearColor(this._oldClearColor),e.setClearAlpha(i),e.autoClear=o}setSize(e,t){this.materialBokeh.uniforms.aspect.value=e/t,this._renderTargetDepth.setSize(e,t)}dispose(){this._renderTargetDepth.dispose(),this._materialDepth.dispose(),this.materialBokeh.dispose(),this._fsQuad.dispose()}}const lt={name:"OutputShader",uniforms:{tDiffuse:{value:null},toneMappingExposure:{value:1}},vertexShader:`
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

		}`};class Bi extends Ze{constructor(){super(),this.isOutputPass=!0,this.uniforms=H.clone(lt.uniforms),this.material=new Js({name:lt.name,uniforms:this.uniforms,vertexShader:lt.vertexShader,fragmentShader:lt.fragmentShader}),this._fsQuad=new Xe(this.material),this._outputColorSpace=null,this._toneMapping=null}render(e,t,s){this.uniforms.tDiffuse.value=s.texture,this.uniforms.toneMappingExposure.value=e.toneMappingExposure,(this._outputColorSpace!==e.outputColorSpace||this._toneMapping!==e.toneMapping)&&(this._outputColorSpace=e.outputColorSpace,this._toneMapping=e.toneMapping,this.material.defines={},ei.getTransfer(this._outputColorSpace)===ti&&(this.material.defines.SRGB_TRANSFER=""),this._toneMapping===si?this.material.defines.LINEAR_TONE_MAPPING="":this._toneMapping===ii?this.material.defines.REINHARD_TONE_MAPPING="":this._toneMapping===oi?this.material.defines.CINEON_TONE_MAPPING="":this._toneMapping===Xt?this.material.defines.ACES_FILMIC_TONE_MAPPING="":this._toneMapping===ni?this.material.defines.AGX_TONE_MAPPING="":this._toneMapping===zs?this.material.defines.NEUTRAL_TONE_MAPPING="":this._toneMapping===ai&&(this.material.defines.CUSTOM_TONE_MAPPING=""),this.material.needsUpdate=!0),this.renderToScreen===!0?(e.setRenderTarget(null),this._fsQuad.render(e)):(e.setRenderTarget(t),this.clear&&e.clear(e.autoClearColor,e.autoClearDepth,e.autoClearStencil),this._fsQuad.render(e))}dispose(){this.material.dispose(),this._fsQuad.dispose()}}class Gi extends Ze{constructor(e,t,s=0,i=0){super(),this.scene=e,this.camera=t,this.sampleLevel=4,this.unbiased=!0,this.stencilBuffer=!1,this.clearColor=s,this.clearAlpha=i,this._sampleRenderTarget=null,this._oldClearColor=new z,this._copyUniforms=H.clone(J.uniforms),this._copyMaterial=new L({uniforms:this._copyUniforms,vertexShader:J.vertexShader,fragmentShader:J.fragmentShader,transparent:!0,depthTest:!1,depthWrite:!1,premultipliedAlpha:!0,blending:wt}),this._fsQuad=new Xe(this._copyMaterial)}dispose(){this._sampleRenderTarget&&(this._sampleRenderTarget.dispose(),this._sampleRenderTarget=null),this._copyMaterial.dispose(),this._fsQuad.dispose()}setSize(e,t){this._sampleRenderTarget&&this._sampleRenderTarget.setSize(e,t)}render(e,t,s){this._sampleRenderTarget||(this._sampleRenderTarget=new W(s.width,s.height,{type:K,stencilBuffer:this.stencilBuffer}),this._sampleRenderTarget.texture.name="SSAARenderPass.sample");const i=ji[Math.max(0,Math.min(this.sampleLevel,5))],o=e.autoClear;e.autoClear=!1,e.getClearColor(this._oldClearColor);const n=e.getClearAlpha(),a=1/i.length,l=1/32;this._copyUniforms.tDiffuse.value=this._sampleRenderTarget.texture;const h={fullWidth:s.width,fullHeight:s.height,offsetX:0,offsetY:0,width:s.width,height:s.height},c=Object.assign({},this.camera.view);c.enabled&&Object.assign(h,c);for(let d=0;d<i.length;d++){const f=i[d];this.camera.setViewOffset&&this.camera.setViewOffset(h.fullWidth,h.fullHeight,h.offsetX+f[0]*.0625,h.offsetY+f[1]*.0625,h.width,h.height);let v=a;if(this.unbiased){const u=-.5+(d+.5)/i.length;v+=l*u}this._copyUniforms.opacity.value=v,e.setClearColor(this.clearColor,this.clearAlpha),e.setRenderTarget(this._sampleRenderTarget),e.clear(),e.render(this.scene,this.camera),e.setRenderTarget(this.renderToScreen?null:t),d===0&&(e.setClearColor(0,0),e.clear()),this._fsQuad.render(e)}this.camera.setViewOffset&&c.enabled?this.camera.setViewOffset(c.fullWidth,c.fullHeight,c.offsetX,c.offsetY,c.width,c.height):this.camera.clearViewOffset&&this.camera.clearViewOffset(),e.autoClear=o,e.setClearColor(this._oldClearColor,n)}}const ji=[[[0,0]],[[4,4],[-4,-4]],[[-2,-6],[6,-2],[-6,2],[2,6]],[[1,-3],[-1,3],[5,1],[-3,-5],[-5,5],[-7,-1],[3,7],[7,-7]],[[1,1],[-1,-3],[-3,2],[4,-1],[-5,-2],[2,5],[5,3],[3,-5],[-2,6],[0,-7],[-4,-6],[-6,4],[-8,0],[7,-4],[6,7],[-7,-8]],[[-4,-7],[-7,-5],[-3,-5],[-5,-4],[-1,-4],[-2,-2],[-6,-1],[-4,0],[-7,1],[-1,2],[-6,3],[-3,3],[-7,6],[-3,6],[-5,7],[-1,7],[5,-7],[1,-6],[6,-5],[4,-4],[2,-3],[7,-2],[1,-1],[4,-1],[2,1],[6,2],[0,4],[4,4],[2,5],[7,5],[5,6],[3,7]]];class Vi extends Gi{constructor(e,t,s,i){super(e,t,s,i),this.sampleLevel=0,this.accumulate=!1,this.accumulateIndex=-1,this._sampleRenderTarget=null,this._holdRenderTarget=null}render(e,t,s,i){if(this.accumulate===!1){super.render(e,t,s,i),this.accumulateIndex=-1;return}const o=$i[5];this._sampleRenderTarget===null&&(this._sampleRenderTarget=new W(s.width,s.height,{type:K}),this._sampleRenderTarget.texture.name="TAARenderPass.sample"),this._holdRenderTarget===null&&(this._holdRenderTarget=new W(s.width,s.height,{type:K,depthBuffer:!1}),this._holdRenderTarget.texture.name="TAARenderPass.hold"),this.accumulateIndex===-1&&(super.render(e,this._holdRenderTarget,s,i),this.accumulateIndex=0);const n=e.autoClear;e.autoClear=!1,e.getClearColor(this._oldClearColor);const a=e.getClearAlpha(),l=1/o.length;if(this.accumulateIndex>=0&&this.accumulateIndex<o.length){this._copyUniforms.opacity.value=l,this._copyUniforms.tDiffuse.value=t.texture;const c=Math.pow(2,this.sampleLevel);for(let d=0;d<c;d++){const f=this.accumulateIndex,v=o[f];if(this.camera.setViewOffset&&this.camera.setViewOffset(s.width,s.height,v[0]*.0625,v[1]*.0625,s.width,s.height),e.setRenderTarget(t),e.setClearColor(this.clearColor,this.clearAlpha),e.clear(),e.render(this.scene,this.camera),e.setRenderTarget(this._sampleRenderTarget),this.accumulateIndex===0&&(e.setClearColor(0,0),e.clear()),this._fsQuad.render(e),this.accumulateIndex++,this.accumulateIndex>=o.length)break}this.camera.clearViewOffset&&this.camera.clearViewOffset()}e.setClearColor(this.clearColor,this.clearAlpha);const h=this.accumulateIndex*l;h>0&&(this._copyUniforms.opacity.value=1,this._copyUniforms.tDiffuse.value=this._sampleRenderTarget.texture,e.setRenderTarget(t),e.clear(),this._fsQuad.render(e)),h<1&&(this._copyUniforms.opacity.value=1-h,this._copyUniforms.tDiffuse.value=this._holdRenderTarget.texture,e.setRenderTarget(t),this._fsQuad.render(e)),e.autoClear=n,e.setClearColor(this._oldClearColor,a)}dispose(){super.dispose(),this._holdRenderTarget&&this._holdRenderTarget.dispose()}}const $i=[[[0,0]],[[4,4],[-4,-4]],[[-2,-6],[6,-2],[-6,2],[2,6]],[[1,-3],[-1,3],[5,1],[-3,-5],[-5,5],[-7,-1],[3,7],[7,-7]],[[1,1],[-1,-3],[-3,2],[4,-1],[-5,-2],[2,5],[5,3],[3,-5],[-2,6],[0,-7],[-4,-6],[-6,4],[-8,0],[7,-4],[6,7],[-7,-8]],[[-4,-7],[-7,-5],[-3,-5],[-5,-4],[-1,-4],[-2,-2],[-6,-1],[-4,0],[-7,1],[-1,2],[-6,3],[-3,3],[-7,6],[-3,6],[-5,7],[-1,7],[5,-7],[1,-6],[6,-5],[4,-4],[2,-3],[7,-2],[1,-1],[4,-1],[2,1],[6,2],[0,4],[4,4],[2,5],[7,5],[5,6],[3,7]]],Hi={name:"FXAAShader",uniforms:{tDiffuse:{value:null},resolution:{value:new B(1/1024,1/512)}},vertexShader:`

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

		}`};class Wi extends Ve{constructor(e=document.createElement("div")){super(),this.isCSS2DObject=!0,this.element=e,this.element.style.position="absolute",this.element.style.userSelect="none",this.element.setAttribute("draggable",!1),this.center=new B(.5,.5),this.rotation2D=0,this.addEventListener("removed",function(){this.traverse(function(t){t.element&&t.element instanceof t.element.ownerDocument.defaultView.Element&&t.element.parentNode!==null&&t.element.remove()})})}copy(e,t){return super.copy(e,t),this.element=e.element.cloneNode(!0),this.center=e.center,this.rotation2D=e.rotation2D,this}}const ye=new D,hs=new F,us=new F,ds=new D,fs=new D;class Ki{constructor(e={}){const t=this;let s,i,o,n;const a={objects:new WeakMap},l=e.element!==void 0?e.element:document.createElement("div");l.style.overflow="hidden",this.domElement=l,this.sortObjects=!0,this.getSize=function(){return{width:s,height:i}},this.render=function(u,m){u.matrixWorldAutoUpdate===!0&&u.updateMatrixWorld(),m.parent===null&&m.matrixWorldAutoUpdate===!0&&m.updateMatrixWorld(),hs.copy(m.matrixWorldInverse),us.multiplyMatrices(m.projectionMatrix,hs),c(u,u,m),this.sortObjects&&v(u)},this.setSize=function(u,m){s=u,i=m,o=s/2,n=i/2,l.style.width=u+"px",l.style.height=m+"px"};function h(u){u.isCSS2DObject&&(u.element.style.display="none");for(let m=0,p=u.children.length;m<p;m++)h(u.children[m])}function c(u,m,p){if(u.visible===!1){h(u);return}if(u.isCSS2DObject){ye.setFromMatrixPosition(u.matrixWorld),ye.applyMatrix4(us);const g=ye.z>=-1&&ye.z<=1&&u.layers.test(p.layers)===!0,y=u.element;if(y.style.display=g===!0?"":"none",g===!0){u.onBeforeRender(t,m,p);const x=100*u.center.x,b=100*u.center.y;y.style.transformOrigin=`${x}% ${b}%`;const C=-u.rotation2D,k=ye.x*o+o,A=-ye.y*n+n;y.style.transform=`translate(${-x}%, ${-b}%) translate(${k}px, ${A}px) rotate(${C}rad)`,y.parentNode!==l&&l.appendChild(y),u.onAfterRender(t,m,p)}const w={distanceToCameraSquared:d(p,u)};a.objects.set(u,w)}for(let g=0,y=u.children.length;g<y;g++)c(u.children[g],m,p)}function d(u,m){return ds.setFromMatrixPosition(u.matrixWorld),fs.setFromMatrixPosition(m.matrixWorld),ds.distanceToSquared(fs)}function f(u){const m=[];return u.traverseVisible(function(p){p.isCSS2DObject&&m.push(p)}),m}function v(u){const m=f(u).sort(function(g,y){if(g.renderOrder!==y.renderOrder)return y.renderOrder-g.renderOrder;const w=a.objects.get(g).distanceToCameraSquared,x=a.objects.get(y).distanceToCameraSquared;return w-x}),p=m.length;for(let g=0,y=m.length;g<y;g++)m[g].element.style.zIndex=p-g}}}const Qi={glow:"--range-glow",fog:"--range-fog-scale",exposure:"--range-exposure"};function qi(r=document.documentElement){const e=getComputedStyle(r),t={};for(const[s,i]of Object.entries(Qi)){const o=Number.parseFloat(e.getPropertyValue(i));Number.isFinite(o)&&(t[s]=o)}return t}function Us(r,e={}){const t=(e.glow??(r.light?0:1))>=.5,s=e.exposure??(t?1.05:1),i=e.fog??(t?1:.35);if(t)return{glow:t,exposure:s,fogScale:i,toneMapping:Xt,blending:wt,bloom:!0,environment:.35,hemisphere:.9,key:2.1,rim:.6,host:{metalness:.62,roughness:.34,emissive:.14,envMapIntensity:.9},gain:{compromised:1.6,contained:.9,shadowed:1.1,halo:1.4,edge:1.1,wire:1,infraEmissive:.8},selected:n=>n.multiplyScalar(1.9),hover:n=>n.multiplyScalar(1.45),district:{body:.16,zone:.022},outline:null,shadowOpacity:.38,vignette:.9,conduitIntensity:.62,reflect:.22};const o=r.conduit;return{glow:t,exposure:s,fogScale:i,toneMapping:zs,blending:ri,bloom:!1,environment:.2,hemisphere:1.1,key:1.6,rim:.25,host:{metalness:.08,roughness:.72,emissive:0,envMapIntensity:.35},gain:{compromised:1,contained:1,shadowed:1,halo:1,edge:1,wire:1,infraEmissive:.2},selected:n=>n.lerp(o,.6),hover:n=>n.lerp(o,.3),district:{body:.08,zone:.14},outline:r.outline||new z(.06,.08,.11),shadowOpacity:.2,vignette:.3,conduitIntensity:.7,reflect:.12}}let Fs=wt;function Zi(r){Fs=r}function Q(){return Fs}const ee=`
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`,Os=`
  float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float vnoise(vec3 p) {
    vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float n000 = hash13(i), n100 = hash13(i + vec3(1,0,0)), n010 = hash13(i + vec3(0,1,0)), n110 = hash13(i + vec3(1,1,0));
    float n001 = hash13(i + vec3(0,0,1)), n101 = hash13(i + vec3(1,0,1)), n011 = hash13(i + vec3(0,1,1)), n111 = hash13(i + vec3(1,1,1));
    return mix(mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y), mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z);
  }
  float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }
`;function Xi(r,e,t){return new L({uniforms:{uTime:{value:0},uState:{value:e},uCount:{value:t},uBase:{value:r.conduit.clone()},uHappened:{value:r.happened.clone()},uDefended:{value:r.defended.clone()},uEncrypted:{value:r.encrypted.clone()},uDim:{value:r.muted.clone()},uIntensity:{value:1}},vertexShader:`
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
        ${ee}
      }`,transparent:!0,depthWrite:!1,blending:Q()})}function ms(r){return new L({uniforms:{uTime:{value:0},uColor:{value:r.clone()},uHit:{value:-10},uHitDir:{value:new D(0,1,0)},uAlpha:{value:1}},vertexShader:`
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
        ${ee}
      }`,transparent:!0,depthWrite:!1,blending:Q(),side:De})}function Yi(r){return new L({uniforms:{uProgress:{value:0},uColor:{value:r.clone()}},vertexShader:"varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",fragmentShader:`
      uniform float uProgress; uniform vec3 uColor; varying vec2 vUv;
      void main() {
        float r = length(vUv - 0.5) * 2.0; float ring = uProgress;
        float band = smoothstep(0.09, 0.0, abs(r - ring)) + 0.35 * smoothstep(0.25, 0.0, abs(r - ring * 0.8));
        float a = band * (1.0 - uProgress) * (r < 1.0 ? 1.0 : 0.0);
        gl_FragColor = vec4(uColor * 2.2, a);
        ${ee}
      }`,transparent:!0,depthWrite:!1,blending:Q(),side:De})}function Ji(r){return new L({uniforms:{uTime:{value:0},uColor:{value:r.clone()},uConfidence:{value:.5},uReveal:{value:0}},vertexShader:`
      varying vec2 vUv; varying vec3 vNormal; varying vec3 vView; varying vec3 vWorld;
      void main() { vUv = uv; vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xyz; vec4 mv = viewMatrix * world; vNormal = normalize(normalMatrix * normal); vView = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,fragmentShader:`
      uniform float uTime; uniform vec3 uColor; uniform float uConfidence; uniform float uReveal;
      varying vec2 vUv; varying vec3 vNormal; varying vec3 vView; varying vec3 vWorld;
      ${Os}
      void main() {
        float along = vUv.y;
        if (along > uReveal) discard;
        float facing = abs(dot(normalize(vNormal), normalize(vView)));
        float body = pow(facing, 1.5);
        float n = fbm(vec3(vWorld.xz * 0.6, along * 4.0 - uTime * 1.4));
        float bands = 0.55 + 0.45 * sin((along * 18.0 - uTime * 5.0));
        float a = body * (0.25 + 0.75 * n) * bands * (0.12 + 0.88 * uConfidence) * smoothstep(0.0, 0.08, along) * smoothstep(uReveal, uReveal - 0.05, along);
        gl_FragColor = vec4(uColor * (1.2 + n), a * 0.85);
        ${ee}
      }`,transparent:!0,depthWrite:!1,blending:Q(),side:De})}function ps(r){return new L({uniforms:{uTime:{value:0},uColor:{value:r.clone()},uAlpha:{value:1},uGlitch:{value:.3}},vertexShader:`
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
        ${ee}
      }`,transparent:!0,depthWrite:!1,blending:Q()})}function eo(r,e){const t={uDissolve:{value:0},uEdge:{value:e.clone()}};return r.onBeforeCompile=s=>{Object.assign(s.uniforms,t),s.vertexShader=s.vertexShader.replace("#include <common>",`#include <common>
varying vec3 vDissolvePos;`).replace("#include <worldpos_vertex>",`#include <worldpos_vertex>
        #ifdef USE_INSTANCING
          vDissolvePos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vDissolvePos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`),s.fragmentShader=s.fragmentShader.replace("#include <common>",`#include <common>
uniform float uDissolve; uniform vec3 uEdge; varying vec3 vDissolvePos;
${Os}`).replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
        float dn = fbm(vDissolvePos * 2.2);
        if (uDissolve > 0.001 && dn < uDissolve) discard;
        float edge = uDissolve > 0.001 ? smoothstep(uDissolve + 0.08, uDissolve, dn) : 0.0;
        totalEmissiveRadiance += uEdge * edge * 3.0;`)},r.customProgramCacheKey=()=>"dissolve",r.userData.dissolve=t,t}function to(r){return new L({uniforms:{uHead:{value:0},uTail:{value:.35},uWidth:{value:.22},uColor:{value:r.clone()},uFade:{value:1}},vertexShader:`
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
        ${ee}
      }`,transparent:!0,depthWrite:!1,blending:Q(),side:De})}function so(r,e,t=!0){return new L({uniforms:{uTop:{value:r.clone()},uHorizon:{value:e.clone()},uTime:{value:0},uStars:{value:t?1:0}},vertexShader:"varying vec3 vDir; void main() { vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }",fragmentShader:`
      uniform vec3 uTop; uniform vec3 uHorizon; uniform float uTime; uniform float uStars; varying vec3 vDir;
      float h(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      void main() {
        float y = clamp(vDir.y, -0.2, 1.0);
        vec3 col = mix(uHorizon, uTop, smoothstep(-0.05, 0.6, y));
        vec3 cell = floor(vDir * 260.0);
        float star = step(0.9975, h(cell)) * smoothstep(0.02, 0.3, y) * uStars;
        col += star * (0.6 + 0.4 * sin(uTime * 2.0 + h(cell + 1.0) * 30.0)) * vec3(0.9);
        gl_FragColor = vec4(col, 1.0);
        ${ee}
      }`,side:Yt,depthWrite:!1})}const $e={uniforms:{color:{value:null},tDiffuse:{value:null},textureMatrix:{value:null},uGround:{value:new z},uGrid:{value:new z},uTime:{value:0},uReflect:{value:.35}},vertexShader:`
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
      float minor = gridLine(vWorld.xz, 1.7) * 0.06; float major = gridLine(vWorld.xz, 8.5) * 0.2;
      vec3 col = uGround + uGrid * (minor + major) * fade * 0.55 + refl * uReflect * fade;
      gl_FragColor = vec4(col, 1.0);
      ${ee}
    }`};function io(r){const e=new L({uniforms:H.clone($e.uniforms),vertexShader:$e.vertexShader,fragmentShader:$e.fragmentShader});return e.uniforms.uGround.value.copy(r.ground),e.uniforms.uGrid.value.copy(r.grid),e.uniforms.uReflect.value=0,e.uniforms.textureMatrix.value=new F,e.uniforms.tDiffuse.value=new Zt(new Uint8Array([0,0,0,255]),1,1),e.uniforms.tDiffuse.value.needsUpdate=!0,e}function oo(r,e=1){return new L({uniforms:{uTime:{value:0},uPixelRatio:{value:e},uScale:{value:380},uColors:{value:[r.happened,r.encrypted,r.happened,r.happened,r.defended,r.conduit].map(t=>t.clone())}},vertexShader:`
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
        ${ee}
      }`,transparent:!0,depthWrite:!1,blending:Q()})}const no={uniforms:{tDiffuse:{value:null},uVignette:{value:.9},uAberration:{value:0},uTime:{value:0},uGrain:{value:.014}},vertexShader:"varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",fragmentShader:`
    uniform sampler2D tDiffuse; uniform float uVignette; uniform float uAberration; uniform float uTime; uniform float uGrain; varying vec2 vUv;
    void main() {
      vec2 c = vUv - 0.5; float d = length(c);
      vec2 off = c * uAberration * 0.012;
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      col *= mix(1.0, smoothstep(0.85, 0.25, d), uVignette * 0.55);
      float g = fract(sin(dot(vUv * (uTime + 1.0), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      col += g * uGrain;
      gl_FragColor = vec4(col, 1.0);
    }`},ao={uniforms:{tDiffuse:{value:null},uTime:{value:0},uSources:{value:Array.from({length:8},()=>new D)},uCount:{value:0},uAspect:{value:1},uStrength:{value:1}},vertexShader:"varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",fragmentShader:`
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
    }`},vs=["low","medium","high","ultra"],ro=Object.freeze({vignette:!1,chromatic:!1,heat:!1}),Ie=Object.freeze({strength:.32,radius:.45,threshold:.74,eventBoost:.6}),jt={low:{label:"Low",pixelRatio:.75,shadows:!1,shadowMapSize:512,ssao:!1,bloom:!1,dof:!1,antialias:"none",reflections:!1,particles:400,labels:"selected",lodNear:18,heat:!1,chromatic:!1},medium:{label:"Medium",pixelRatio:1,shadows:!0,shadowMapSize:1024,ssao:!1,bloom:!0,dof:!1,antialias:"fxaa",reflections:!1,particles:1200,labels:"important",lodNear:34,heat:!1,chromatic:!1},high:{label:"High",pixelRatio:1.25,shadows:!0,shadowMapSize:2048,ssao:!0,bloom:!0,dof:!1,antialias:"fxaa",reflections:!0,particles:2400,labels:"important",lodNear:52,heat:!1,chromatic:!1},ultra:{label:"Ultra",pixelRatio:2,shadows:!0,shadowMapSize:4096,ssao:!0,bloom:!0,dof:!0,antialias:"taa",reflections:!0,particles:6e3,labels:"all",lodNear:80,heat:!1,chromatic:!1}};function lo(r,e=1){const t=jt[r]||jt.medium;return{level:jt[r]?r:"medium",...t,pixelRatio:Math.min(t.pixelRatio,Math.max(e,.5))}}function wn({webgl2:r=!0,maxTextureSize:e=4096,cores:t=4,mobile:s=!1,reducedMotion:i=!1}={}){return!r||s||t<=2||e<4096?"low":i||t<=4?"medium":"high"}function co({minFps:r=30,holdSeconds:e=2,windowSize:t=90}={}){return{minFps:r,holdSeconds:e,windowSize:t,frames:[],lowFor:0,cooldown:0,downgrades:0}}function ho(r,e,t,s=!0){const i=r.frames.concat([Math.max(.1,t)]).slice(-r.windowSize),n=1e3/(i.reduce((v,u)=>v+u,0)/i.length),a=t/1e3,l=Math.max(0,r.cooldown-a);let h=i.length>=Math.min(30,r.windowSize)&&n<r.minFps?r.lowFor+a:0,c=null,d=r.downgrades;const f=vs.indexOf(e);return s&&l===0&&h>=r.holdSeconds&&f>0?(c=vs[f-1],h=0,d+=1,{next:{...r,frames:[],lowFor:h,cooldown:3,downgrades:d},change:c,fps:n}):{next:{...r,frames:i,lowFor:h,cooldown:l,downgrades:d},change:c,fps:n}}function uo(r){if(!r.length)return{fps:0,avgMs:0,minFps:0,p95Ms:0};const e=[...r].sort((i,o)=>i-o),t=r.reduce((i,o)=>i+o,0)/r.length,s=e[Math.min(e.length-1,Math.floor(e.length*.95))];return{fps:1e3/t,avgMs:t,minFps:1e3/e[e.length-1],p95Ms:s}}const Ne=1/60,fo=["lit","wireframe","normals","depth","shadow-map","ambient-only","diffuse-only","specular-only","lod"];function bn(){var r;try{const t=document.createElement("canvas").getContext("webgl2");if(!t)return{webgl2:!1};const s={webgl2:!0,maxTextureSize:t.getParameter(t.MAX_TEXTURE_SIZE),renderer:""},i=t.getExtension("WEBGL_debug_renderer_info");return i&&(s.renderer=String(t.getParameter(i.UNMASKED_RENDERER_WEBGL)||"")),(r=t.getExtension("WEBGL_lose_context"))==null||r.loseContext(),s}catch{return{webgl2:!1}}}class mo{constructor(){this.items=new Set}track(e){if(!e)return e;if(Array.isArray(e))return e.forEach(t=>this.track(t)),e;if((e.dispose||e instanceof Ve)&&this.items.add(e),e instanceof Ve&&(e.geometry&&this.track(e.geometry),e.material&&this.track(e.material)),e instanceof fi){for(const t of Object.values(e))t instanceof ns&&this.track(t);if(e.uniforms)for(const t of Object.values(e.uniforms))t&&t.value instanceof ns&&this.track(t.value)}return e}untrack(e){this.items.delete(e)}dispose(){for(const e of this.items)e instanceof Ve?e.removeFromParent():typeof e.dispose=="function"&&e.dispose();this.items.clear()}get size(){return this.items.size}}class Mn{constructor(e,{quality:t="medium",reducedMotion:s=!1,colors:i,effects:o={}}={}){var a,l;this.container=e,this.reducedMotion=s,this.colors=i,this.resources=new mo,this.systems=[],this.listeners=new Map,this.time=0,this.accumulator=0,this.frameTimes=[],this.autoQuality=co(),this.autoQualityEnabled=!0,this.debugView="lit",this.postEnabled=!0,this.paused=!1,this.aberrationPulse=0,this.effects={...ro,...o},this.heatSources=[],this.lastFrame=performance.now(),this.disposed=!1;const n=new li({antialias:!1,powerPreference:"high-performance",preserveDrawingBuffer:!1,stencil:!1});n.outputColorSpace=yt,n.toneMapping=((a=i==null?void 0:i.scene)==null?void 0:a.toneMapping)??Xt,n.toneMappingExposure=((l=i==null?void 0:i.scene)==null?void 0:l.exposure)??1.05,n.shadowMap.enabled=!0,n.shadowMap.type=ci,n.domElement.className="rng-canvas";try{const h=n.getContext(),c=h.getExtension("WEBGL_debug_renderer_info");this.rendererName=String(h.getParameter(c?c.UNMASKED_RENDERER_WEBGL:h.RENDERER)||"")}catch{this.rendererName=""}this.softwareRenderer=/swiftshader|llvmpipe|software|softpipe/i.test(this.rendererName),n.domElement.setAttribute("aria-label","Interactive 3D cyber range"),n.domElement.setAttribute("role","img"),n.domElement.tabIndex=0,e.appendChild(n.domElement),this.renderer=n,this.gl=n.getContext(),this.labels=new Ki,this.labels.domElement.className="rng-labels",e.appendChild(this.labels.domElement),this.scene=new Kt,this.scene.name="range-root",this.camera=new hi(50,1,.1,2e3),this.camera.position.set(30,34,46),this.camera.name="main-camera",this._onContextLost=h=>{h.preventDefault(),this.emit("contextlost")},n.domElement.addEventListener("webglcontextlost",this._onContextLost),this.composer=null,this.setQuality(t),this._resize=new ResizeObserver(()=>this.resize()),this._resize.observe(e),this.resize(),this._loop=this._loop.bind(this),this.raf=requestAnimationFrame(this._loop)}on(e,t){return this.listeners.has(e)||this.listeners.set(e,new Set),this.listeners.get(e).add(t),()=>{var s;return(s=this.listeners.get(e))==null?void 0:s.delete(t)}}emit(e,t){for(const s of this.listeners.get(e)||[])s(t)}addSystem(e){return this.systems.push(e),e}removeSystem(e){this.systems=this.systems.filter(t=>t!==e)}setQuality(e){this.quality=lo(e,window.devicePixelRatio||1);const t=this.renderer;t.setPixelRatio(this.quality.pixelRatio),t.shadowMap.enabled=this.quality.shadows,this.scene.traverse(s=>{var i;(s.isDirectionalLight||s.isSpotLight)&&(s.castShadow=this.quality.shadows,s.shadow&&(s.shadow.mapSize.set(this.quality.shadowMapSize,this.quality.shadowMapSize),(i=s.shadow.map)==null||i.dispose(),s.shadow.map=null)),s.material&&(Array.isArray(s.material)?s.material:[s.material]).forEach(n=>{n.needsUpdate=!0})}),this._buildComposer(),this.emit("quality",this.quality)}_buildComposer(){var o,n,a,l,h;(o=this.composer)==null||o.dispose();const e=this._size||{w:1,h:1},t=new Li(this.renderer,new W(e.w,e.h,{type:K,samples:0})),s=this.quality;if(this.passes={},s.antialias==="taa"&&!this.reducedMotion){const c=new Vi(this.scene,this.camera,0,0);c.sampleLevel=2,c.unbiased=!0,this.passes.render=c}else this.passes.render=new Ui(this.scene,this.camera);if(t.addPass(this.passes.render),s.ssao){const c=new re(this.scene,this.camera,e.w,e.h,12);c.kernelRadius=.9,c.minDistance=.002,c.maxDistance=.06,this.passes.ssao=c,t.addPass(c)}if(s.bloom&&((a=(n=this.colors)==null?void 0:n.scene)==null?void 0:a.bloom)!==!1){const c=new Te(new B(e.w,e.h),Ie.strength,Ie.radius,Ie.threshold);this.passes.bloom=c,t.addPass(c)}if(this.effects.heat){const c=new Gt(ao);this.passes.heat=c,t.addPass(c)}if(s.dof&&!this.reducedMotion){const c=new Ni(this.scene,this.camera,{focus:60,aperture:12e-5,maxblur:.006});this.passes.dof=c,t.addPass(c)}const i=new Gt(no);if(this.passes.finish=i,i.uniforms.uVignette.value=this.effects.vignette?((h=(l=this.colors)==null?void 0:l.scene)==null?void 0:h.vignette)??.9:0,t.addPass(i),t.addPass(new Bi),s.antialias==="fxaa"||s.antialias==="taa"){const c=new Gt(Hi);this.passes.fxaa=c,t.addPass(c)}this.composer=t,this._size&&this.resize()}resize(){var s,i;const e=Math.max(1,this.container.clientWidth),t=Math.max(1,this.container.clientHeight);if(this._size={w:e,h:t},this.renderer.setSize(e,t,!1),this.renderer.domElement.style.width=`${e}px`,this.renderer.domElement.style.height=`${t}px`,this.labels.setSize(e,t),this.camera.aspect=e/t,this._applyViewShift(),this.composer){this.composer.setPixelRatio(this.renderer.getPixelRatio()),this.composer.setSize(e,t);const o=this.renderer.getPixelRatio();(s=this.passes)!=null&&s.fxaa&&this.passes.fxaa.material.uniforms.resolution.value.set(1/(e*o),1/(t*o)),(i=this.passes)!=null&&i.heat&&(this.passes.heat.uniforms.uAspect.value=e/t)}this.emit("resize",{w:e,h:t})}setInsets({left:e=0,right:t=0}={}){this.insets={left:e,right:t},this._applyViewShift()}freeAspect(){var i,o;const{w:e,h:t}=this._size||{w:1,h:1};return Math.max(160,e-(((i=this.insets)==null?void 0:i.left)||0)-(((o=this.insets)==null?void 0:o.right)||0))/Math.max(1,t)}_applyViewShift(){var i,o;const{w:e,h:t}=this._size||{w:1,h:1},s=Math.round(((((i=this.insets)==null?void 0:i.right)||0)-(((o=this.insets)==null?void 0:o.left)||0))/2);s&&e>2*Math.abs(s)?this.camera.setViewOffset(e,t,s,0,e,t):this.camera.clearViewOffset(),this.camera.updateProjectionMatrix()}setDebugView(e){this.debugView=fo.includes(e)?e:"lit",this.emit("debugview",this.debugView)}pulseAberration(e=1){this.reducedMotion||(this.aberrationPulse=Math.max(this.aberrationPulse,e))}setEffects(e={}){var i,o,n;const t={...this.effects,...e},s=t.heat!==this.effects.heat;this.effects=t,s&&this.composer?this._buildComposer():(i=this.passes)!=null&&i.finish&&(this.passes.finish.uniforms.uVignette.value=t.vignette?((n=(o=this.colors)==null?void 0:o.scene)==null?void 0:n.vignette)??.9:0)}_loop(e){if(this.disposed)return;this.raf=requestAnimationFrame(this._loop);const t=Math.min(250,e-this.lastFrame);if(this.lastFrame=e,this.paused||document.hidden)return;this.frameTimes.push(t),this.frameTimes.length>240&&this.frameTimes.shift();const s=ho(this.autoQuality,this.quality.level,t,this.autoQualityEnabled);this.autoQuality=s.next,s.change&&(this.setQuality(s.change),this.emit("autoquality",s.change)),this.accumulator+=t/1e3;let i=0;for(;this.accumulator>=Ne&&i<5;){this.time+=Ne;for(const n of this.systems)this._safe(n,"fixedUpdate",Ne);this.accumulator-=Ne,i+=1}i===5&&(this.accumulator=0);const o=this.accumulator/Ne;for(const n of this.systems)this._safe(n,"update",t/1e3,o);this.render()}_safe(e,t,s,i){var o;if(!(!e[t]||e.failed))try{e[t](s,this.time,i)}catch(n){e.failed=!0,console.error(`3D system ${((o=e.constructor)==null?void 0:o.name)||"anonymous"} stopped: ${n.message}`,n)}}render(){var n,a,l,h;const{renderer:e,scene:t,camera:s}=this,i=this.debugView;if(e.info.autoReset=!1,e.info.reset(),(n=this.passes)!=null&&n.finish&&(this.aberrationPulse=Math.max(0,this.aberrationPulse-.03),this.passes.finish.uniforms.uAberration.value=this.effects.chromatic?this.aberrationPulse*1.6+.15:0,this.passes.finish.uniforms.uTime.value=this.time),(a=this.passes)!=null&&a.bloom&&(this.passes.bloom.strength=Ie.strength+this.aberrationPulse*Ie.eventBoost),(l=this.passes)!=null&&l.heat){const c=this.heatSources.slice(0,8);c.forEach((d,f)=>this.passes.heat.uniforms.uSources.value[f].set(d[0],d[1],d[2])),this.passes.heat.uniforms.uCount.value=c.length,this.passes.heat.uniforms.uTime.value=this.time,this.passes.heat.enabled=c.length>0}i!=="lit"&&i!=="lod"&&i!=="ambient-only"&&i!=="diffuse-only"&&i!=="specular-only"?(t.overrideMaterial=this._overrideFor(i),e.setRenderTarget(null),e.render(t,s),t.overrideMaterial=null,i==="shadow-map"&&this._renderShadowMap()):this.postEnabled&&this.composer?this.composer.render():(e.setRenderTarget(null),e.render(t,s)),this.labels.render(t,s);for(const c of this.systems)this._safe(c,"afterRender",0,0);this.stats={calls:e.info.render.calls,triangles:e.info.render.triangles,points:e.info.render.points,lines:e.info.render.lines,geometries:e.info.memory.geometries,textures:e.info.memory.textures,programs:((h=e.info.programs)==null?void 0:h.length)||0,...uo(this.frameTimes.slice(-120)),level:this.quality.level,downgrades:this.autoQuality.downgrades}}_overrideFor(e){var t;return this._overrides||(this._overrides={}),this._overrides[e]||(e==="wireframe"?this._overrides[e]=new U({color:((t=this.colors)==null?void 0:t.conduit)||new z(1,1,1),wireframe:!0}):e==="normals"?this._overrides[e]=new Es:e==="depth"||e==="shadow-map"?this._overrides[e]=new Ps({depthPacking:ui}):this._overrides[e]=null),this._overrides[e]}_renderShadowMap(){var s;const e=this.keyLight;if(!((s=e==null?void 0:e.shadow)!=null&&s.map))return;if(!this._shadowQuad){const i=new L({uniforms:{tDepth:{value:null}},vertexShader:"varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",fragmentShader:`#include <packing>
uniform sampler2D tDepth; varying vec2 vUv; void main() { float d = unpackRGBAToDepth(texture2D(tDepth, vUv)); gl_FragColor = vec4(vec3(d), 1.0); }`,depthTest:!1,depthWrite:!1}),o=new _(new _e(.7,.7),i);o.position.set(.6,-.6,0),o.frustumCulled=!1,this._shadowQuad={scene:new Kt,cam:new di,quad:o,material:i},this._shadowQuad.scene.add(o)}this._shadowQuad.material.uniforms.tDepth.value=e.shadow.map.texture;const t=this.renderer.autoClear;this.renderer.autoClear=!1,this.renderer.render(this._shadowQuad.scene,this._shadowQuad.cam),this.renderer.autoClear=t}screenshot(){return this.render(),new Promise(e=>this.renderer.domElement.toBlob(t=>e(t),"image/png"))}project(e){const t=new D(e[0],e[1],e[2]).project(this.camera),{w:s,h:i}=this._size||{w:1,h:1},o=t.z>-1&&t.z<1;return{x:(t.x*.5+.5)*s,y:(-t.y*.5+.5)*i,visible:o&&Math.abs(t.x)<=1&&Math.abs(t.y)<=1,inFront:o,ndc:[t.x,t.y,t.z]}}dispose(){var e,t,s,i;this.disposed=!0,cancelAnimationFrame(this.raf),this._resize.disconnect();for(const o of this.systems)(e=o.dispose)==null||e.call(o);this.systems=[],this.resources.dispose(),this.scene.traverse(o=>{var a,l;(l=(a=o.geometry)==null?void 0:a.dispose)==null||l.call(a),(o.material?Array.isArray(o.material)?o.material:[o.material]:[]).forEach(h=>{var c;return(c=h.dispose)==null?void 0:c.call(h)})}),Object.values(this._overrides||{}).forEach(o=>{var n;return(n=o==null?void 0:o.dispose)==null?void 0:n.call(o)}),this._shadowQuad&&(this._shadowQuad.quad.geometry.dispose(),this._shadowQuad.material.dispose()),(t=this.composer)==null||t.dispose(),this.renderer.domElement.removeEventListener("webglcontextlost",this._onContextLost),this.renderer.dispose(),(i=(s=this.renderer).forceContextLoss)==null||i.call(s),this.renderer.domElement.remove(),this.labels.domElement.remove(),this.listeners.clear()}}const ae=(r,e)=>[r[0]+e[0],r[1]+e[1],r[2]+e[2]],be=(r,e)=>[r[0]-e[0],r[1]-e[1],r[2]-e[2]],j=(r,e)=>[r[0]*e,r[1]*e,r[2]*e],po=(r,e)=>r[0]*e[0]+r[1]*e[1]+r[2]*e[2],Mt=r=>Math.sqrt(po(r,r)),vo=(r,e,t)=>[r[0]+(e[0]-r[0])*t,r[1]+(e[1]-r[1])*t,r[2]+(e[2]-r[2])*t],go=r=>{const e=Mt(r);return e>1e-12?j(r,1/e):[0,0,0]};function yo(r,e,t,s,i){const o=1-i,n=o*o*o,a=3*o*o*i,l=3*o*i*i,h=i*i*i;return[0,1,2].map(c=>n*r[c]+a*e[c]+l*t[c]+h*s[c])}function xo(r,e,t,s,i){const o=i*i,n=o*i,a=(1-3*i+3*o-n)/6,l=(4-6*o+3*n)/6,h=(1+3*i+3*o-3*n)/6,c=n/6;return[0,1,2].map(d=>a*r[d]+l*e[d]+h*t[d]+c*s[d])}function wo(r,e,t,s,i,o=.5){const n=(g,y,w)=>g+Math.max(Math.pow(Mt(be(w,y)),o),1e-6),l=n(0,r,e),h=n(l,e,t),c=n(h,t,s),d=l+(h-l)*i,f=ae(j(r,(l-d)/(l-0)),j(e,(d-0)/(l-0))),v=ae(j(e,(h-d)/(h-l)),j(t,(d-l)/(h-l))),u=ae(j(t,(c-d)/(c-h)),j(s,(d-h)/(c-h))),m=ae(j(f,(h-d)/(h-0)),j(v,(d-0)/(h-0))),p=ae(j(v,(c-d)/(c-l)),j(u,(d-l)/(c-l)));return ae(j(m,(h-d)/(h-l)),j(p,(d-l)/(h-l)))}function Me(r,{kind:e="catmull",samples:t=24,closed:s=!1}={}){if(!Array.isArray(r)||r.length<2)throw new Error("A path needs at least two points.");const i=r.map(m=>[Number(m[0]),Number(m[1]),Number(m[2])]);let o;if(e==="bezier"){if(i.length!==4)throw new Error("A cubic Bezier path takes exactly four control points.");o=m=>yo(i[0],i[1],i[2],i[3],m)}else{const m=i.length,p=w=>s?i[(w%m+m)%m]:w<0?ae(i[0],be(i[0],i[1])):w>=m?ae(i[m-1],be(i[m-1],i[m-2])):i[w],g=s?m:m-1,y=e==="bspline"?xo:wo;o=w=>{const x=Math.min(Math.max(w,0),1)*g,b=Math.min(Math.floor(x),g-1);return y(p(b-1),p(b),p(b+1),p(b+2),x-b)}}const n=e==="bezier"?1:s?i.length:i.length-1,a=Math.max(8,n*t),l=[0];let h=o(0);for(let m=1;m<=a;m+=1){const p=o(m/a);l.push(l[m-1]+Mt(be(p,h))),h=p}const c=l[a],d=m=>{const p=Math.min(Math.max(m,0),1)*c;let g=0,y=a;for(;g<y;){const b=g+y>>1;l[b]<p?g=b+1:y=b}if(g===0)return 0;const w=l[g]-l[g-1],x=w>0?(p-l[g-1])/w:0;return(g-1+x)/a},f=m=>o(d(m));return{kind:e,length:c,point:f,tangent:m=>{const p=1/(a*4),g=o(Math.max(d(m)-p,0)),y=o(Math.min(d(m)+p,1));return go(be(y,g))},sample:m=>Array.from({length:m},(p,g)=>f(m===1?0:g/(m-1))),raw:o,paramAt:d}}function gs(r,e,t=.25,s=3){const i=Mt(be(e,r)),o=Math.max(.6,i*t),n=[r];for(let a=1;a<s;a+=1){const l=a/s,h=vo(r,e,l);h[1]+=Math.sin(Math.PI*l)*o,n.push(h)}return n.push(e),n}const bo=r=>r<.5?4*r*r*r:1-Math.pow(-2*r+2,3)/2,Se=55,He=18,Mo=8,_o=72,Y=r=>r*Math.PI/180;function Is(r=Se,e=He){const t=Y(r),s=Y(e);return[Math.sin(s)*Math.cos(t),Math.sin(t),Math.cos(s)*Math.cos(t)]}function So({width:r,depth:e},{fovDeg:t=45,aspect:s=1.6,elevationDeg:i=Se,margin:o=8}={}){const n=Y(t/2),a=Math.atan(Math.tan(n)*s),l=Y(i),h=(r/2+o)/Math.tan(a),c=(e/2*Math.sin(l)+o*.75)/Math.tan(n);return Math.max(h,c,20)}function Vt([r,,e]){return Math.atan2(r,e)}function ys(r,e,t,s){const i=-Math.sin(r),o=-Math.cos(r),n=Math.cos(r),a=-Math.sin(r);return[(n*e+i*t)*s,(a*e+o*t)*s]}function Do([r,e,t],s){const i=Math.cos(s),o=Math.sin(s);return[r*i+t*o,e,-r*o+t*i]}function xs(r,e,t,s){const i=Math.hypot(...r)||1,o=Math.max(t,Math.min(s,i*e));return r.map(n=>n/i*o)}function To([r,e],t,s=10){const i=(t.minX??t.center[0]-t.radius)-s,o=(t.maxX??t.center[0]+t.radius)+s,n=(t.minZ??t.center[2]-t.radius)-s,a=(t.maxZ??t.center[2]+t.radius)+s;return[Math.max(i,Math.min(o,r)),Math.max(n,Math.min(a,e))]}function $t(r,{fovDeg:e=45,aspect:t=1.6,elevationDeg:s=Se,azimuthDeg:i=He,insetTop:o=0}={}){const{center:n}=r,a=Math.max(0,Math.min(.45,o||0)),l=1-a,h=2*Math.atan(Math.tan(Y(e/2))*l)*180/Math.PI,c=t/l,d=Math.max(r.radius||12,12),f=Math.max(24,(r.maxX??n[0]+d)-(r.minX??n[0]-d)),v=Math.max(24,(r.maxZ??n[2]+d)-(r.minZ??n[2]-d)),u=[n[0],0,n[2]];if(s>=89.9){const x=Y(h/2),b=Math.atan(Math.tan(x)*c),C=Math.max((f/2+6)/Math.tan(b),(v/2+6)/Math.tan(x),24);return u[2]-=a*C*Math.tan(Y(e/2)),{position:[u[0],C,u[2]+C*1e-4],target:u}}const m=a>0?Math.atan(a*Math.tan(Y(e/2)))*180/Math.PI:0,p=Math.min(85,s+m),g=So({width:f,depth:v},{fovDeg:h,aspect:c,elevationDeg:p})*1.04,y=Is(p,i),w=[u[0]+y[0]*g,y[1]*g,u[2]+y[2]*g];if(a>0){const x=w[1]/Math.tan(Y(s)),b=Math.hypot(y[0],y[2])||1;return{position:w,target:[w[0]-y[0]/b*x,0,w[2]-y[2]/b*x]}}return{position:w,target:u}}const ko=[{id:"map",label:"Map",short:"Map",key:"M",text:"Drag to move the map, wheel to zoom where you point, right-drag or Alt+drag to rotate. WASD or arrows move, Q/E rotate, +/- zoom, F fits."},{id:"orbit",label:"Orbit",short:"Orbit",key:"O",text:"Drag to orbit, right-drag to pan, wheel to zoom."},{id:"fly",label:"Fly-through",short:"Fly",key:"V",text:"WASD to move, Q/E down/up, drag to look, Shift for speed."},{id:"follow",label:"Follow attacker",short:"Follow",key:"G",text:"The camera chases the attacker’s current position."},{id:"tactical",label:"Top-down",short:"Top-down",key:"T",text:"Straight down on every district. Drag to move, wheel to zoom."},{id:"tour",label:"Cinematic tour",short:"Tour",key:"K",text:"A flight path around the city on a Catmull-Rom curve."}],ct=new Set(["map","orbit","tactical"]),Co=new Set(["KeyW","KeyA","KeyS","KeyD","KeyQ","KeyE","ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Equal","Minus","NumpadAdd","NumpadSubtract"]);class _n{constructor(e,{reducedMotion:t=!1}={}){this.engine=e,this.camera=e.camera,this.dom=e.renderer.domElement,this.reducedMotion=t,this.mode="map",this.bounds={center:[0,0,0],radius:40,minX:-40,maxX:40,minZ:-40,maxZ:40},this.transition=null,this.followTarget=null,this.keys=new Set,this.look={yaw:0,pitch:-.3,dragging:!1,x:0,y:0},this.tourT=0,this.controls=new Fi(this.camera,this.dom),this.controls.enableDamping=!0,this.controls.dampingFactor=.08,this.controls.maxPolarAngle=Math.PI*.49,this.controls.minDistance=4,this.controls.maxDistance=420,this.controls.screenSpacePanning=!1,this._configure("map"),this._onKeyDown=s=>{Ao(s)||s.ctrlKey||s.metaKey||s.altKey||(this.mode==="fly"?this.keys.add(s.code):(this.mode==="map"||this.mode==="tactical")&&Co.has(s.code)&&!s.shiftKey&&(this.keys.add(s.code),s.code.startsWith("Arrow")&&s.preventDefault()))},this._onAltDown=s=>{s.target!==this.dom||this.mode!=="map"||(this.controls.mouseButtons.LEFT=s.altKey?q.ROTATE:q.PAN)},this._onWheel=s=>{if(s.target!==this.dom||this.mode!=="map"&&this.mode!=="tactical"||s.ctrlKey||s.deltaMode!==0||Math.abs(s.deltaX)<1||Math.abs(s.deltaX)<Math.abs(s.deltaY)*.5)return;s.preventDefault(),s.stopImmediatePropagation();const i=this.controls.target,o=this.camera.position.clone().sub(i).toArray(),n=Math.hypot(...o)*.0016,[a,l]=ys(Vt(o),s.deltaX*n,-s.deltaY*n,1);this.pan(a,l)},this._onKeyUp=s=>this.keys.delete(s.code),this._onDown=s=>{this.mode==="fly"&&s.button===0&&(this.look.dragging=!0,this.look.x=s.clientX,this.look.y=s.clientY)},this._onMove=s=>{this.mode!=="fly"||!this.look.dragging||(this.look.yaw-=(s.clientX-this.look.x)*.004,this.look.pitch=Eo(this.look.pitch-(s.clientY-this.look.y)*.004,-1.4,1.2),this.look.x=s.clientX,this.look.y=s.clientY)},this._onUp=()=>{this.look.dragging=!1},window.addEventListener("keydown",this._onKeyDown),window.addEventListener("keyup",this._onKeyUp),window.addEventListener("blur",this._onBlur=()=>this.keys.clear()),window.addEventListener("pointerdown",this._onAltDown,!0),window.addEventListener("wheel",this._onWheel,{capture:!0,passive:!1}),this.dom.addEventListener("pointerdown",this._onDown),window.addEventListener("pointermove",this._onMove),window.addEventListener("pointerup",this._onUp)}_configure(e){const t=this.controls;e==="map"||e==="tactical"?(t.mouseButtons={LEFT:q.PAN,MIDDLE:q.DOLLY,RIGHT:q.ROTATE},t.touches={ONE:st.PAN,TWO:st.DOLLY_ROTATE},t.screenSpacePanning=!1,t.zoomToCursor=!0,t.enableRotate=e==="map",t.minPolarAngle=e==="tactical"?0:gt.degToRad(Mo),t.maxPolarAngle=e==="tactical"?0:gt.degToRad(_o),t.dampingFactor=.12,t.minDistance=6):(t.mouseButtons={LEFT:q.ROTATE,MIDDLE:q.DOLLY,RIGHT:q.PAN},t.touches={ONE:st.ROTATE,TWO:st.DOLLY_PAN},t.zoomToCursor=!1,t.enableRotate=!0,t.minPolarAngle=0,t.maxPolarAngle=Math.PI*.49,t.dampingFactor=.08,t.minDistance=4)}pan(e,t){this.controls.target.x+=e,this.controls.target.z+=t,this.camera.position.x+=e,this.camera.position.z+=t,this._clamp()}_clamp(){const e=this.controls.target,[t,s]=To([e.x,e.z],this.bounds,Math.max(10,(this.bounds.radius||30)*.3));(t!==e.x||s!==e.z)&&this.pan(t-e.x,s-e.z)}zoom(e,{instant:t=!1}={}){const s=this.controls.target,i=xs(this.camera.position.clone().sub(s).toArray(),e,this.controls.minDistance,this.controls.maxDistance),o=[s.x+i[0],s.y+i[1],s.z+i[2]];this.flyTo(o,s.toArray(),{duration:.35,instant:t})}fit({instant:e=!1,reset:t=!1}={}){var n,a;this.mode!=="map"&&this.mode!=="tactical"&&this.setMode("map",{instant:!0,keepView:!0});const s=this.camera.position.clone().sub(this.controls.target).toArray(),i=t?He:Vt(s)*180/Math.PI,o=$t(this.bounds,{fovDeg:this.camera.fov,aspect:((a=(n=this.engine).freeAspect)==null?void 0:a.call(n))||this.camera.aspect||1.6,elevationDeg:this.mode==="tactical"?90:Se,azimuthDeg:i,insetTop:this.insetTop()});return this.flyTo(o.position,o.target,{instant:e,duration:.9}),o}reset({instant:e=!1}={}){return this.setMode("map",{instant:!0,keepView:!0}),this.fit({instant:e,reset:!0})}setBounds(e){this.bounds=e,this._tourPath=null,this.controls.maxDistance=Math.max(120,e.radius*4)}insetTop(){var e;try{return Number((e=this.insetProvider)==null?void 0:e.call(this))||0}catch{return 0}}overview(){var e,t;return $t(this.bounds,{fovDeg:this.camera.fov,aspect:((t=(e=this.engine).freeAspect)==null?void 0:t.call(e))||this.camera.aspect||1.6,elevationDeg:Se,azimuthDeg:He,insetTop:this.insetTop()})}setMode(e,{instant:t=!1,keepView:s=!1}={}){var o,n;if(!ko.some(a=>a.id===e))return;const i=this.mode;if(this.mode=e,this.keys.clear(),this._configure(e),this.controls.mouseButtons.LEFT=e==="orbit"?q.ROTATE:q.PAN,this.controls.enabled=ct.has(e),ct.has(e)&&!ct.has(i)){const a=new D;this.camera.getWorldDirection(a);const l=this.camera.position.clone().add(a.multiplyScalar(30));l.y=0,this.controls.target.copy(l)}if(e==="fly"){const a=new as().setFromQuaternion(this.camera.quaternion,"YXZ");this.look.yaw=a.y,this.look.pitch=a.x}if(e==="tactical"&&!s){const a=$t(this.bounds,{fovDeg:this.camera.fov,aspect:((n=(o=this.engine).freeAspect)==null?void 0:n.call(o))||this.camera.aspect||1.6,elevationDeg:90});this.flyTo(a.position,a.target,{instant:t})}if(e==="map"&&i==="tactical"&&!s){const a=this.controls.target,l=this.camera.position.distanceTo(a),h=Is(Se,He);this.flyTo([a.x+h[0]*l,h[1]*l,a.z+h[2]*l],a.toArray(),{instant:t})}e==="tour"&&(this.tourT=0),this.engine.emit("cameramode",e)}flyTo(e,t,{duration:s=1.3,instant:i=!1}={}){const o=new D(...e),n=new D(...t),a=new F().lookAt(o,n,new D(0,1,0)),l=new it().setFromRotationMatrix(a);if(i||this.reducedMotion){this.camera.position.copy(o),this.camera.quaternion.copy(l),this.controls.target.copy(n),this.transition=null;return}this.transition={from:this.camera.position.clone(),fromQ:this.camera.quaternion.clone(),to:o,toQ:l,target:n,t:0,duration:s}}focus(e,t=14){const s=new D(...e);if(this.mode==="map"||this.mode==="tactical"){const n=this.camera.position.clone().sub(this.controls.target).normalize();this.mode==="tactical"&&n.set(0,1,1e-4).normalize(),this.flyTo(s.clone().addScaledVector(n,t).toArray(),e);return}const i=this.camera.position.clone().sub(s).setY(0);i.lengthSq()<1e-6&&i.set(0,0,1),i.normalize().multiplyScalar(t);const o=s.clone().add(i).setY(s.y+t*.7);this.mode!=="orbit"&&this.mode!=="tactical"&&this.setMode("orbit"),this.flyTo(o.toArray(),e)}_tour(){if(!this._tourPath){const{center:e,radius:t}=this.bounds,s=Math.max(t,16),i=[];for(let o=0;o<8;o+=1){const n=o/8*Math.PI*2,a=(o%2?.35:.75)*s+6,l=s*(o%2?.75:1.2);i.push([e[0]+Math.cos(n)*l,a,e[2]+Math.sin(n)*l])}this._tourPath=Me(i,{kind:"catmull",closed:!0})}return this._tourPath}update(e){const t=this.camera;if(this.transition){const s=this.transition;s.t=Math.min(1,s.t+e/s.duration);const i=bo(s.t);t.position.lerpVectors(s.from,s.to,i),t.quaternion.slerpQuaternions(s.fromQ,s.toQ,i),s.t>=1&&(this.transition=null,this.controls.target.copy(s.target));return}if(ct.has(this.mode))(this.mode==="map"||this.mode==="tactical")&&this.keys.size&&this._keyboard(e),this.controls.update(),this._clamp();else if(this.mode==="fly"){const s=(this.keys.has("ShiftLeft")||this.keys.has("ShiftRight")?40:14)*e,i=new it().setFromEuler(new as(this.look.pitch,this.look.yaw,0,"YXZ"));t.quaternion.slerp(i,1-Math.pow(1e-4,e));const o=new D(0,0,-1).applyQuaternion(t.quaternion),n=new D(1,0,0).applyQuaternion(t.quaternion);this.keys.has("KeyW")&&t.position.addScaledVector(o,s),this.keys.has("KeyS")&&t.position.addScaledVector(o,-s),this.keys.has("KeyA")&&t.position.addScaledVector(n,-s),this.keys.has("KeyD")&&t.position.addScaledVector(n,s),this.keys.has("KeyE")&&(t.position.y+=s),this.keys.has("KeyQ")&&(t.position.y=Math.max(.8,t.position.y-s))}else if(this.mode==="follow"){const s=this.followTarget||this.bounds.center,i=new D(s[0]+9,s[1]+9,s[2]+13);t.position.lerp(i,1-Math.pow(.02,e));const o=new F().lookAt(t.position,new D(s[0],s[1]+.8,s[2]),new D(0,1,0));t.quaternion.slerp(new it().setFromRotationMatrix(o),1-Math.pow(.01,e))}else if(this.mode==="tour"){const s=this._tour();this.tourT=(this.tourT+e*(this.reducedMotion?0:.018))%1;const i=s.point(this.tourT);t.position.set(i[0],i[1],i[2]);const o=this.bounds.center,n=new F().lookAt(t.position,new D(o[0],1.5,o[2]),new D(0,1,0));t.quaternion.slerp(new it().setFromRotationMatrix(n),1-Math.pow(.05,e))}}_keyboard(e){const t=this.keys,s=this.controls.target;let i=this.camera.position.clone().sub(s).toArray();const o=Math.hypot(...i),n=(t.has("KeyD")||t.has("ArrowRight")?1:0)-(t.has("KeyA")||t.has("ArrowLeft")?1:0),a=(t.has("KeyW")||t.has("ArrowUp")?1:0)-(t.has("KeyS")||t.has("ArrowDown")?1:0);if(n||a){const[c,d]=ys(Vt(i),n,a,o*.8*e);this.pan(c,d)}const l=this.mode==="map"?(t.has("KeyQ")?1:0)-(t.has("KeyE")?1:0):0,h=(t.has("Equal")||t.has("NumpadAdd")?-1:0)+(t.has("Minus")||t.has("NumpadSubtract")?1:0);l&&(i=Do(i,l*1.4*e)),h&&(i=xs(i,1+h*1.6*e,this.controls.minDistance,this.controls.maxDistance)),(l||h)&&this.camera.position.set(s.x+i[0],s.y+i[1],s.z+i[2])}dispose(){this.controls.dispose(),window.removeEventListener("blur",this._onBlur),window.removeEventListener("pointerdown",this._onAltDown,!0),window.removeEventListener("wheel",this._onWheel,{capture:!0}),window.removeEventListener("keydown",this._onKeyDown),window.removeEventListener("keyup",this._onKeyUp),this.dom.removeEventListener("pointerdown",this._onDown),window.removeEventListener("pointermove",this._onMove),window.removeEventListener("pointerup",this._onUp)}}function Eo(r,e,t){return Math.min(t,Math.max(e,r))}function Ao(r){const e=r.target;return e&&(e.tagName==="INPUT"||e.tagName==="TEXTAREA"||e.tagName==="SELECT"||e.isContentEditable)}class Sn{constructor(e,{resolve:t,onHover:s,onPick:i,onBox:o,onContext:n,onDouble:a,setNavigation:l,near:h,nearRadius:c=14}){this.engine=e,this.dom=e.renderer.domElement,this.raycaster=new mi,this.raycaster.params.Line={threshold:.4},this.pointer=new B,this.targets=[],this.resolve=t,this.onHover=s,this.onPick=i,this.onBox=o,this.onContext=n,this.onDouble=a,this.setNavigation=l,this.near=h,this.nearRadius=c,this.down=null,this.hovered=null,this.boxEl=document.createElement("div"),this.boxEl.className="rng-box-select",this.boxEl.hidden=!0,e.container.appendChild(this.boxEl),this._move=this._move.bind(this),this._down=this._down.bind(this),this._up=this._up.bind(this),this._context=this._context.bind(this),this._dbl=this._dbl.bind(this),this.dom.addEventListener("pointermove",this._move),this.dom.addEventListener("pointerdown",this._down),window.addEventListener("pointerup",this._up),this.dom.addEventListener("contextmenu",this._context),this.dom.addEventListener("dblclick",this._dbl),this.lastMove=0}setTargets(e){this.targets=e.filter(Boolean)}_ndc(e){const t=this.dom.getBoundingClientRect();return this.pointer.set((e.clientX-t.left)/t.width*2-1,-((e.clientY-t.top)/t.height)*2+1),{x:e.clientX-t.left,y:e.clientY-t.top}}pickAt(e){const t=this._ndc(e);this.raycaster.setFromCamera(this.pointer,this.engine.camera);const s=this.raycaster.intersectObjects(this.targets,!1);let i=null;for(const n of s){const a=this.resolve(n);if(!a)continue;const l={...a,point:n.point.toArray(),distance:n.distance};if(a.kind==="host"||a.kind==="infra"||a.kind==="event")return l;i||(i=l)}const o=this.near?Po(this.near(),t,this.nearRadius):null;return o?{kind:o.kind||"host",id:o.id,point:o.point||null,distance:o.d}:i}_move(e){var o;if(this.down&&e.shiftKey){const n=this._ndc(e),a=Math.min(n.x,this.down.x),l=Math.min(n.y,this.down.y);Object.assign(this.boxEl.style,{left:`${a}px`,top:`${l}px`,width:`${Math.abs(n.x-this.down.x)}px`,height:`${Math.abs(n.y-this.down.y)}px`}),this.boxEl.hidden=!1;return}const t=performance.now();if(t-this.lastMove<30)return;this.lastMove=t;const s=this.pickAt(e),i=s?`${s.kind}:${s.id}`:null;i!==this.hovered&&(this.hovered=i,this.dom.style.cursor=s?"pointer":"",(o=this.onHover)==null||o.call(this,s,e))}_down(e){var s;if(e.button===2){this.rightDown={x:e.clientX,y:e.clientY};return}if(e.button!==0)return;const t=this._ndc(e);this.down={...t,shift:e.shiftKey,t:performance.now()},e.shiftKey&&((s=this.setNavigation)==null||s.call(this,!1))}_up(e){var o,n,a;const t=this.down;if(this.down=null,!t)return;t.shift&&((o=this.setNavigation)==null||o.call(this,!0));const s=this.dom.getBoundingClientRect(),i={x:e.clientX-s.left,y:e.clientY-s.top};if(t.shift&&!this.boxEl.hidden){this.boxEl.hidden=!0,(n=this.onBox)==null||n.call(this,{x0:Math.min(i.x,t.x),y0:Math.min(i.y,t.y),x1:Math.max(i.x,t.x),y1:Math.max(i.y,t.y)});return}this.boxEl.hidden=!0,!(Math.hypot(i.x-t.x,i.y-t.y)>5||e.target!==this.dom)&&((a=this.onPick)==null||a.call(this,this.pickAt(e),e))}_context(e){var s;e.preventDefault();const t=this.rightDown;this.rightDown=null,!(t&&Math.hypot(e.clientX-t.x,e.clientY-t.y)>5)&&((s=this.onContext)==null||s.call(this,this.pickAt(e),e))}_dbl(e){var t;(t=this.onDouble)==null||t.call(this,this.pickAt(e),e)}dispose(){this.dom.removeEventListener("pointermove",this._move),this.dom.removeEventListener("pointerdown",this._down),window.removeEventListener("pointerup",this._up),this.dom.removeEventListener("contextmenu",this._context),this.dom.removeEventListener("dblclick",this._dbl),this.boxEl.remove()}}function Dn(r,e){return r.filter(t=>t.visible!==!1&&t.x>=e.x0&&t.x<=e.x1&&t.y>=e.y0&&t.y<=e.y1).map(t=>t.id)}function Po(r,e,t){let s=null;for(const i of r||[]){if(!i||i.visible===!1)continue;const o=Math.hypot(i.x-e.x,i.y-e.y);o<=t&&(!s||o<s.d)&&(s={...i,d:o})}return s}const zo={happened:"--range-happened",predicted:"--range-predicted",defended:"--range-defended",shadow:"--range-shadow",detected:"--range-detected",encrypted:"--range-encrypted",skyTop:"--range-sky-top",skyHorizon:"--range-sky-horizon",ground:"--range-ground",grid:"--range-grid",conduit:"--range-conduit",hostBody:"--range-host-body",hostTrim:"--range-host-trim",label:"--range-label",outline:"--range-outline",muted:"--text-muted",zone_campus:"--range-zone-campus",zone_dmz:"--range-zone-dmz",zone_servers:"--range-zone-servers",zone_datacenter:"--range-zone-datacenter",zone_iot:"--range-zone-iot",zone_core:"--range-zone-core",zone_edge:"--range-zone-edge"};function Ro(r=document.documentElement){const e=document.createElement("span");e.setAttribute("aria-hidden","true"),e.style.position="absolute",e.style.visibility="hidden",r.append(e);try{const t={};for(const[s,i]of Object.entries(zo)){e.style.color="",e.style.color=`var(${i})`;const o=getComputedStyle(e).color;if(!o)throw new Error(`Design token ${i} is missing.`);t[s]=o}return t}finally{e.remove()}}function Lo(r){const e=String(r).match(/-?[\d.]+/g);if(!e||e.length<3)throw new Error(`Cannot read colour ${r}`);const[t,s,i]=e.slice(0,3).map(Number),o=t>1||s>1||i>1||!String(r).includes("srgb")?255:1;return new z().setRGB(t/o,s/o,i/o,yt)}function Uo(r,e=!1){const t={light:e};for(const[s,i]of Object.entries(r))t[s]=Lo(i);return t}function Tn(){const r=document.documentElement.getAttribute("data-theme")==="light",e=Uo(Ro(),r);return e.scene=Us(e,qi()),e}class _t extends _{constructor(e,t={}){super(e),this.isReflector=!0,this.type="Reflector",this.forceUpdate=!1,this._reflectionCameras=new WeakMap;const s=this,i=t.color!==void 0?new z(t.color):new z(8355711),o=t.textureWidth||512,n=t.textureHeight||512,a=t.clipBias||0,l=t.shader||_t.ReflectorShader,h=t.multisample!==void 0?t.multisample:4,c=new pi,d=new D,f=new D,v=new D,u=new F,m=new D(0,0,-1),p=new rs,g=new D,y=new D,w=new rs,x=new F,b=new W(o,n,{samples:h,type:K}),C=new L({name:l.name!==void 0?l.name:"unspecified",uniforms:H.clone(l.uniforms),fragmentShader:l.fragmentShader,vertexShader:l.vertexShader});C.uniforms.tDiffuse.value=b.texture,C.uniforms.color.value=i,C.uniforms.textureMatrix.value=x,this.material=C,this.onBeforeRender=function(k,A,E){const S=this.getReflectionCamera(E);if(f.setFromMatrixPosition(s.matrixWorld),v.setFromMatrixPosition(E.matrixWorld),u.extractRotation(s.matrixWorld),d.set(0,0,1),d.applyMatrix4(u),g.subVectors(f,v),g.dot(d)>0===!0&&this.forceUpdate===!1)return;g.reflect(d).negate(),g.add(f),u.extractRotation(E.matrixWorld),m.set(0,0,-1),m.applyMatrix4(u),m.add(v),y.subVectors(f,m),y.reflect(d).negate(),y.add(f),S.position.copy(g),S.up.set(0,1,0),S.up.applyMatrix4(u),S.up.reflect(d),S.lookAt(y),S.far=E.far,S.updateMatrixWorld(),S.projectionMatrix.copy(E.projectionMatrix),x.set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1),x.multiply(S.projectionMatrix),x.multiply(S.matrixWorldInverse),x.multiply(s.matrixWorld),c.setFromNormalAndCoplanarPoint(d,f),c.applyMatrix4(S.matrixWorldInverse),p.set(c.normal.x,c.normal.y,c.normal.z,c.constant);const T=S.projectionMatrix;S.isOrthographicCamera?(w.x=(Math.sign(p.x)+T.elements[8])/T.elements[0],w.y=(Math.sign(p.y)+T.elements[9])/T.elements[5],w.z=-E.far,w.w=1):(w.x=(Math.sign(p.x)+T.elements[8])/T.elements[0],w.y=(Math.sign(p.y)+T.elements[9])/T.elements[5],w.z=-1,w.w=(1+T.elements[10])/T.elements[14]),p.multiplyScalar(2/p.dot(w)),T.elements[2]=p.x,T.elements[6]=p.y,S.isOrthographicCamera?(T.elements[10]=p.z-a,T.elements[14]=p.w-1):(T.elements[10]=p.z+1-a,T.elements[14]=p.w),s.visible=!1;const G=k.getRenderTarget(),ce=k.xr.enabled,he=k.shadowMap.autoUpdate;k.xr.enabled=!1,k.shadowMap.autoUpdate=!1,k.setRenderTarget(b),k.state.buffers.depth.setMask(!0),k.autoClear===!1&&k.clear(),k.render(A,S),k.xr.enabled=ce,k.shadowMap.autoUpdate=he,k.setRenderTarget(G);const te=E.viewport;te!==void 0&&k.state.viewport(te),s.visible=!0,this.forceUpdate=!1},this.getRenderTarget=function(){return b},this.dispose=function(){b.dispose(),s.material.dispose()},this.getReflectionCamera=function(k){let A=this._reflectionCameras.get(k);return A===void 0&&(A=k.clone(),this._reflectionCameras.set(k,A)),A}}}_t.ReflectorShader={name:"ReflectorShader",uniforms:{color:{value:null},tDiffuse:{value:null},textureMatrix:{value:null}},vertexShader:`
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

		}`};class Fo extends Kt{constructor(){super(),this.name="RoomEnvironment",this.position.y=-3.5;const e=new bt;e.deleteAttribute("uv");const t=new V({side:Yt}),s=new V,i=new Rs(16777215,900,28,2);i.position.set(.418,16.199,.3),this.add(i);const o=new _(e,t);o.position.set(-.757,13.219,.717),o.scale.set(31.713,28.305,28.591),this.add(o);const n=new Ge(e,s,6),a=new Ve;a.position.set(-10.906,2.009,1.846),a.rotation.set(0,-.195,0),a.scale.set(2.328,7.905,4.651),a.updateMatrix(),n.setMatrixAt(0,a.matrix),a.position.set(-5.607,-.754,-.758),a.rotation.set(0,.994,0),a.scale.set(1.97,1.534,3.955),a.updateMatrix(),n.setMatrixAt(1,a.matrix),a.position.set(6.167,.857,7.803),a.rotation.set(0,.561,0),a.scale.set(3.927,6.285,3.687),a.updateMatrix(),n.setMatrixAt(2,a.matrix),a.position.set(-2.017,.018,6.124),a.rotation.set(0,.333,0),a.scale.set(2.002,4.566,2.064),a.updateMatrix(),n.setMatrixAt(3,a.matrix),a.position.set(2.291,-.756,-2.621),a.rotation.set(0,-.286,0),a.scale.set(1.546,1.552,1.496),a.updateMatrix(),n.setMatrixAt(4,a.matrix),a.position.set(-2.193,-.369,-5.547),a.rotation.set(0,.516,0),a.scale.set(3.875,3.487,2.986),a.updateMatrix(),n.setMatrixAt(5,a.matrix),this.add(n);const l=new _(e,xe(50));l.position.set(-16.116,14.37,8.208),l.scale.set(.1,2.428,2.739),this.add(l);const h=new _(e,xe(50));h.position.set(-16.109,18.021,-8.207),h.scale.set(.1,2.425,2.751),this.add(h);const c=new _(e,xe(17));c.position.set(14.904,12.198,-1.832),c.scale.set(.15,4.265,6.331),this.add(c);const d=new _(e,xe(43));d.position.set(-.462,8.89,14.52),d.scale.set(4.38,5.441,.088),this.add(d);const f=new _(e,xe(20));f.position.set(3.235,11.486,-12.541),f.scale.set(2.5,2,.1),this.add(f);const v=new _(e,xe(100));v.position.set(0,20,0),v.scale.set(1,.1,1),this.add(v)}dispose(){const e=new Set;this.traverse(t=>{t.isMesh&&(e.add(t.geometry),e.add(t.material))});for(const t of e)t.dispose()}}function xe(r){return new vi({color:0,emissive:16777215,emissiveIntensity:r})}const $={spark:0,lock:1,shard:2,exfil:3,shield:4,mote:5};class Oo{constructor(e,t=4e3,s=1){this.capacity=t,this.cursor=0,this.time=0;const i=new ge;this.position=new I(new Float32Array(t*3),3),this.velocity=new I(new Float32Array(t*3),3),this.birth=new I(new Float32Array(t).fill(-1e3),1),this.life=new I(new Float32Array(t),1),this.size=new I(new Float32Array(t),1),this.kind=new I(new Float32Array(t),1);for(const o of[this.position,this.velocity,this.birth,this.life,this.size,this.kind])o.setUsage(gi);i.setAttribute("position",this.position),i.setAttribute("aVel",this.velocity),i.setAttribute("aBirth",this.birth),i.setAttribute("aLife",this.life),i.setAttribute("aSize",this.size),i.setAttribute("aKind",this.kind),i.boundingSphere=new Ls(new D,1e5),this.material=oo(e,s),this.points=new yi(i,this.material),this.points.frustumCulled=!1,this.points.renderOrder=5,this.points.name="gpu-particles",this.dirty=null,this.emitted=0}setColors(e){[e.happened,e.encrypted,e.happened,e.happened,e.defended,e.conduit].forEach((s,i)=>this.material.uniforms.uColors.value[i].copy(s))}_mark(e){this.dirty?(this.dirty.min=Math.min(this.dirty.min,e),this.dirty.max=Math.max(this.dirty.max,e)):this.dirty={min:e,max:e}}emitOne(e,t,{life:s=1,size:i=.3,kind:o=0,delay:n=0}={}){const a=this.cursor;this.cursor=(this.cursor+1)%this.capacity,this.position.array.set(e,a*3),this.velocity.array.set(t,a*3),this.birth.array[a]=this.time+n,this.life.array[a]=s,this.size.array[a]=i,this.kind.array[a]=o,this._mark(a),this.cursor===0&&(this._wrapped=!0),this.emitted+=1}burst(e,{count:t=40,speed:s=4,life:i=.9,size:o=.25,kind:n=$.spark,up:a=.6,rng:l=Math.random}={}){for(let h=0;h<t;h+=1){const c=l()*2-1,d=l()*Math.PI*2,f=Math.sqrt(1-c*c),v=s*(.4+l()*.6);this.emitOne(e,[f*Math.cos(d)*v,(Math.abs(c)+a)*v,f*Math.sin(d)*v],{life:i*(.6+l()*.6),size:o*(.6+l()*.8),kind:n})}}stream(e,{count:t=30,duration:s=1.6,life:i=.5,size:o=.28,kind:n=$.exfil,jitter:a=.15,rng:l=Math.random}={}){if(!(!e||e.length<2))for(let h=0;h<t;h+=1){const c=h/t,d=Math.min(e.length-2,Math.floor(c*(e.length-1))),f=e[d],v=e[d+1],u=[(v[0]-f[0])*2,(v[1]-f[1])*2,(v[2]-f[2])*2],m=[f[0]+(l()-.5)*a,f[1]+(l()-.5)*a,f[2]+(l()-.5)*a];this.emitOne(m,u,{life:i,size:o,kind:n,delay:c*s})}}ambient(e,t=300,s=Math.random){for(let i=0;i<t;i+=1){const o=[e.minX+s()*(e.maxX-e.minX),1+s()*14,e.minZ+s()*(e.maxZ-e.minZ)];this.emitOne(o,[(s()-.5)*.2,(s()-.3)*.15,(s()-.5)*.2],{life:1e6,size:.12+s()*.12,kind:$.mote})}}update(e){if(this.time+=e,this.material.uniforms.uTime.value=this.time,this.dirty){const{min:t,max:s}=this.dirty;for(const[i,o]of[[this.position,3],[this.velocity,3],[this.birth,1],[this.life,1],[this.size,1],[this.kind,1]])i.clearUpdateRanges(),i.addUpdateRange(t*o,(s-t+1)*o),i.needsUpdate=!0;this.dirty=null}}alive(){let e=0;for(let t=0;t<this.capacity;t+=1){const s=this.time-this.birth.array[t];s>=0&&s<=this.life.array[t]&&(e+=1)}return e}dispose(){this.points.geometry.dispose(),this.material.dispose()}}const ws=["core","campus","dmz","servers","datacenter","iot"],Io={datacenter:-90,servers:-150,iot:-30,campus:150,dmz:30},pt=3.4,We=2.4,No=.62;function Bo(r,e=pt){const t=Math.max(1,Math.ceil(Math.sqrt(r*1.4))),s=Math.max(1,Math.ceil(r/t));return{cols:t,rows:s,width:t*e+2.6,depth:s*e+2.6}}function Go(r,e=4){const t=Math.min(e,Math.max(1,r)),s=Math.max(1,Math.ceil(r/e));return{cols:t,rows:s,width:t*We*1.6+3,depth:s*We*2+3}}function jo(r){const e=new Map,t=[];for(const i of r)i.rack&&!i.decoy?(e.has(i.rack)||e.set(i.rack,[]),e.get(i.rack).push(i)):t.push(i);return{racks:[...e.entries()].sort((i,o)=>i[0].localeCompare(o[0])).map(([i,o])=>({id:i,hosts:o.sort((n,a)=>(n.slot??0)-(a.slot??0))})),free:t.sort((i,o)=>+!!i.decoy-+!!o.decoy||i.id.localeCompare(o.id))}}function Vo(r){if(!r||!Array.isArray(r.hosts))throw new Error("computeLayout needs a generated network.");const e=Object.fromEntries((r.zones||[]).map(u=>[u.id,u])),t=new Map;for(const u of r.hosts)t.has(u.zone)||t.set(u.zone,[]),t.get(u.zone).push(u);const s={};for(const[u,m]of t){const{racks:p,free:g}=jo(m),y=Bo(g.length),w=p.length?Go(p.length):{width:0,depth:0,cols:0,rows:0};s[u]={racks:p,free:g,freeFp:y,rackFp:w,width:Math.max(y.width,w.width,8),depth:(g.length?y.depth:0)+(p.length?w.depth:0)+(g.length&&p.length?1:0)+1},s[u].depth=Math.max(s[u].depth,8)}const i=s.core||{width:8,depth:8},o=Math.hypot(i.width,i.depth)/2,n=[],a={},l=(u,m,p)=>{var w;const g=s[u];n.push({id:u,name:((w=e[u])==null?void 0:w.name)||u,center:[m,p],size:[g.width,g.depth],hostCount:(t.get(u)||[]).length});let y=p-g.depth/2+1.8;if(g.free.length){const{cols:x}=g.freeFp;g.free.forEach((b,C)=>{const k=C%x,A=Math.floor(C/x),E=m-(x-1)*pt/2+k*pt,S=y+A*pt+.4;a[b.id]={id:b.id,kind:"host",zone:u,position:[E,0,S],rack:null,slot:null}}),y+=g.freeFp.depth}if(g.racks.length){const{cols:x}=g.rackFp;g.racks.forEach((b,C)=>{const k=C%x,A=Math.floor(C/x),E=m-(x-1)*We*1.6/2+k*We*1.6,S=y+A*We*2+.6;b.hosts.forEach((P,T)=>{a[P.id]={id:P.id,kind:"host",zone:u,position:[E,.35+T*No,S],rack:b.id,slot:T,rackBase:[E,0,S]}})})}};t.has("core")&&l("core",0,0);for(const u of ws.slice(1)){if(!t.has(u))continue;const m=s[u],p=o+Math.hypot(m.width,m.depth)/2+7,g=Io[u]*Math.PI/180;l(u,Be(Math.cos(g)*p),Be(Math.sin(g)*p))}const h=[...t.keys()].filter(u=>!ws.includes(u)).sort();h.forEach((u,m)=>{const p=2*Math.PI*(m+.5)/Math.max(h.length,1),g=s[u],y=o*2+Math.hypot(g.width,g.depth)+16;l(u,Be(Math.cos(p)*y),Be(Math.sin(p)*y))});const c=Object.fromEntries(n.map(u=>[u.id,u]));for(const u of r.infra||[]){let m;if(u.type==="switch"&&c[u.zone]){const p=c[u.zone],g=$o([-p.center[0],-p.center[1]]),y=u.zone==="core"?[p.center[0],p.center[1]+p.size[1]/2+1.2]:[p.center[0]+g[0]*(Math.min(p.size[0],p.size[1])/2+1.4),p.center[1]+g[1]*(Math.min(p.size[0],p.size[1])/2+1.4)];m=[y[0],0,y[1]]}else if(u.id==="core-rtr"||u.type==="router"&&!a["core-rtr"]){const p=c.core;m=p?[p.center[0]+p.size[0]/2+3.2,0,p.center[1]+p.size[1]/2+3.2]:[0,0,0]}else if(u.id==="dc-fw"){const p=c.datacenter||c.servers;m=p?[p.center[0]*.55,0,p.center[1]*.55+2]:[0,0,-12]}else if(u.id==="edge-fw"){const p=c.dmz;m=p?[p.center[0]+p.size[0]/2+5,0,p.center[1]-1]:[20,0,0]}else if(u.type==="internet"){const p=c.dmz;m=p?[p.center[0]+p.size[0]/2+18,4.5,p.center[1]-6]:[40,4.5,0]}else m=[0,0,0];a[u.id]={id:u.id,kind:"infra",zone:u.zone,type:u.type,position:m.map(Be)}}const d=Object.values(a).map(u=>u.position[0]).concat(n.flatMap(u=>[u.center[0]-u.size[0]/2,u.center[0]+u.size[0]/2])),f=Object.values(a).map(u=>u.position[2]).concat(n.flatMap(u=>[u.center[1]-u.size[1]/2,u.center[1]+u.size[1]/2])),v={minX:Math.min(...d),maxX:Math.max(...d),minZ:Math.min(...f),maxZ:Math.max(...f)};return v.center=[(v.minX+v.maxX)/2,0,(v.minZ+v.maxZ)/2],v.radius=Math.hypot(v.maxX-v.minX,v.maxZ-v.minZ)/2,{districts:n,nodes:a,bounds:v}}function $o(r){const e=Math.hypot(r[0],r[1]);return e>1e-9?[r[0]/e,r[1]/e]:[0,1]}function Be(r){return Math.round(r*1e3)/1e3}function Ho(r,e=!1){const t=r[0].index!==null,s=new Set(Object.keys(r[0].attributes)),i=new Set(Object.keys(r[0].morphAttributes)),o={},n={},a=r[0].morphTargetsRelative,l=new ge;let h=0;for(let c=0;c<r.length;++c){const d=r[c];let f=0;if(t!==(d.index!==null))return console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index "+c+". All geometries must have compatible attributes; make sure index attribute exists among all geometries, or in none of them."),null;for(const v in d.attributes){if(!s.has(v))return console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index "+c+'. All geometries must have compatible attributes; make sure "'+v+'" attribute exists among all geometries, or in none of them.'),null;o[v]===void 0&&(o[v]=[]),o[v].push(d.attributes[v]),f++}if(f!==s.size)return console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index "+c+". Make sure all geometries have the same number of attributes."),null;if(a!==d.morphTargetsRelative)return console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index "+c+". .morphTargetsRelative must be consistent throughout all geometries."),null;for(const v in d.morphAttributes){if(!i.has(v))return console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index "+c+".  .morphAttributes must be consistent throughout all geometries."),null;n[v]===void 0&&(n[v]=[]),n[v].push(d.morphAttributes[v])}if(e){let v;if(t)v=d.index.count;else if(d.attributes.position!==void 0)v=d.attributes.position.count;else return console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index "+c+". The geometry must have either an index or a position attribute"),null;l.addGroup(h,v,c),h+=v}}if(t){let c=0;const d=[];for(let f=0;f<r.length;++f){const v=r[f].index;for(let u=0;u<v.count;++u)d.push(v.getX(u)+c);c+=r[f].attributes.position.count}l.setIndex(d)}for(const c in o){const d=bs(o[c]);if(!d)return console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed while trying to merge the "+c+" attribute."),null;l.setAttribute(c,d)}for(const c in n){const d=n[c][0].length;if(d!==0){l.morphAttributes=l.morphAttributes||{},l.morphAttributes[c]=[];for(let f=0;f<d;++f){const v=[];for(let m=0;m<n[c].length;++m)v.push(n[c][m][f]);const u=bs(v);if(!u)return console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed while trying to merge the "+c+" morphAttribute."),null;l.morphAttributes[c].push(u)}}}return l}function bs(r){let e,t,s,i=-1,o=0;for(let h=0;h<r.length;++h){const c=r[h];if(e===void 0&&(e=c.array.constructor),e!==c.array.constructor)return console.error("THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.array must be of consistent array types across matching attributes."),null;if(t===void 0&&(t=c.itemSize),t!==c.itemSize)return console.error("THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.itemSize must be consistent across matching attributes."),null;if(s===void 0&&(s=c.normalized),s!==c.normalized)return console.error("THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.normalized must be consistent across matching attributes."),null;if(i===-1&&(i=c.gpuType),i!==c.gpuType)return console.error("THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.gpuType must be consistent across matching attributes."),null;o+=c.count*t}const n=new e(o),a=new I(n,t,s);let l=0;for(let h=0;h<r.length;++h){const c=r[h];if(c.isInterleavedBufferAttribute){const d=l/t;for(let f=0,v=c.count;f<v;f++)for(let u=0;u<t;u++){const m=c.getComponent(f,u);a.setComponent(f+d,u,m)}}else n.set(c.array,l);l+=c.count*t}return i!==void 0&&(a.gpuType=i),a}function M(r,e,t,s=0,i=0,o=0){const n=new bt(r,e,t);return n.translate(s,i+e/2,o),n}function R(r,e,t,s=0,i=0,o=0,n=20){const a=new dt(r,e,t,n);return a.translate(s,i+t/2,o),a}function Ms(r,e=0,t=0,s=0,i=16){const o=new je(r,i,Math.max(6,i/2));return o.translate(e,t,s),o}function Z(r,e,t=0,s=0,i=0,o=24){const n=new ve(r,e,6,o);return n.rotateX(Math.PI/2),n.translate(t,s,i),n}function Ke(r){const e=r.map(s=>s.index?s.toNonIndexed():s);e.forEach(s=>{for(const i of Object.keys(s.attributes))["position","normal","uv"].includes(i)||s.deleteAttribute(i)});const t=Ho(e,!1);return r.forEach(s=>s.dispose()),e.forEach(s=>s.dispose()),t.computeBoundingBox(),t.computeBoundingSphere(),t}const N=()=>R(.78,.86,.12,0,0,0,28),_s={workstation:()=>[N(),M(1.1,.06,.6,0,.62,0),M(.06,.5,.06,-.45,.12,-.2),M(.06,.5,.06,.45,.12,-.2),M(.06,.5,.06,-.45,.12,.2),M(.06,.5,.06,.45,.12,.2),M(.8,.5,.05,0,.74,-.15),M(.1,.1,.1,0,.68,-.1),M(.26,.56,.5,.62,.12,0)],laptop:()=>[N(),M(.8,.05,.55,0,.5,.05),(()=>{const r=M(.8,.5,.04,0,0,0);return r.rotateX(-.25),r.translate(0,.55,-.22),r})(),M(.9,.38,.62,0,.12,0)],printer:()=>[N(),M(.9,.55,.7,0,.12,0),M(.7,.05,.5,0,.7,.05),M(.6,.12,.25,0,.32,.42)],web_server:()=>[N(),M(.7,1.25,.8,0,.12,0),M(.72,.04,.82,0,.5,0),M(.72,.04,.82,0,.9,0),Ms(.16,0,1.6,0,12),R(.02,.02,.25,0,1.37,0,6)],mail_server:()=>[N(),M(.7,1.15,.8,0,.12,0),M(.5,.32,.04,0,.62,.42),(()=>{const r=new Qt(.2,.18,4);return r.rotateY(Math.PI/4),r.translate(0,1.38,0),r})()],app_server:()=>[N(),M(.62,1.4,.72,0,.12,0),M(.64,.05,.74,0,.6,0),M(.64,.05,.74,0,1.05,0),Z(.32,.03,0,1.6,0,18)],vpn_gateway:()=>[N(),M(1,.45,.7,0,.12,0),R(.03,.03,.7,-.35,.57,0,6),R(.03,.03,.7,.35,.57,0,6),Z(.22,.04,0,.9,0,16)],file_server:()=>[N(),M(.9,1,.8,0,.12,0),M(.8,.12,.05,0,.35,.41),M(.8,.12,.05,0,.6,.41),M(.8,.12,.05,0,.85,.41)],database:()=>[N(),R(.5,.5,.34,0,.14,0,28),R(.5,.5,.34,0,.52,0,28),R(.5,.5,.34,0,.9,0,28),Z(.5,.03,0,.5,0,28),Z(.5,.03,0,.88,0,28)],storage:()=>[N(),M(1,.8,.9,0,.12,0),M(.9,.3,.8,0,.92,0),M(.92,.04,.05,0,.5,.46)],pki_server:()=>[N(),M(.7,1.1,.7,0,.12,0),Z(.18,.06,0,1.5,0,14),M(.1,.32,.1,0,1.22,0)],domain_controller:()=>[R(.9,1,.18,0,0,0,32),M(.8,1.6,.8,0,.18,0),(()=>{const r=new Qt(.58,.7,4);return r.rotateY(Math.PI/4),r.translate(0,2.13,0),r})(),Z(.72,.04,0,.6,0,32),Z(.72,.04,0,1.3,0,32)],rack_server:()=>[M(.92,.46,.84,0,0,0),M(.8,.06,.02,0,.2,.43)],iot_camera:()=>[N(),R(.05,.05,.9,0,.12,0,8),M(.18,.18,.4,0,1,.1),R(.07,.07,.1,0,0,0,12)],iot_sensor:()=>[N(),R(.18,.22,.5,0,.12,0,12),R(.015,.015,.55,0,.62,0,6),Ms(.06,0,1.2,0,8)],mqtt_broker:()=>[N(),M(.6,.8,.6,0,.12,0),Z(.3,.03,0,1.1,0,18),Z(.42,.025,0,1.25,0,22)],plc:()=>[N(),M(1,.6,.4,0,.12,0),M(.12,.42,.06,-.3,.2,.22),M(.12,.42,.06,0,.2,.22),M(.12,.42,.06,.3,.2,.22)]},Ss={iot_camera:r=>(r[3].rotateX(Math.PI/2),r[3].translate(0,1.09,.32),r)},Ds={default:()=>[R(.7,.78,.12,0,0,0,10),M(.7,1,.7,0,.12,0)],workstation:()=>[R(.7,.78,.12,0,0,0,10),M(1,.7,.6,0,.12,0)],database:()=>[R(.7,.78,.12,0,0,0,10),R(.5,.5,1.1,0,.12,0,10)],domain_controller:()=>[R(.9,1,.18,0,0,0,10),M(.8,1.6,.8,0,.18,0)],rack_server:()=>[M(.92,.46,.84,0,0,0)]},Ht=new Map;function we(r,e="high"){const t=`${r}:${e}`;if(Ht.has(t))return Ht.get(t);let s;e==="low"?s=(Ds[r]||Ds.default)():(s=(_s[r]||_s.app_server)(),Ss[r]&&(s=Ss[r](s)));const i=Ke(s);return i.name=t,Ht.set(t,i),i}function Wo(r){return r==="rack_server"?.5:we(r,"high").boundingBox.max.y}function Ko(r=8){const e=.35+r*.62+.2;return Ke([M(1.1,.08,1,0,0,0),M(1.1,.08,1,0,e-.08,0),M(.06,e,.06,-.52,0,-.47),M(.06,e,.06,.52,0,-.47),M(.06,e,.06,-.52,0,.47),M(.06,e,.06,.52,0,.47)])}function Qo(r){if(r==="firewall"){const e=[M(2.6,1.7,.36,0,0,0)];for(let t=0;t<6;t+=1)e.push(M(.08,1.78,.48,-1.1+t*.44,0,0));return Ke(e)}return r==="router"?Ke([R(.9,1,.32,0,0,0,32),R(.04,.04,.9,-.6,.32,0,6),R(.04,.04,.9,.6,.32,0,6),R(.04,.04,.9,0,.32,-.6,6),Z(.95,.05,0,.34,0,32)]):r==="switch"?Ke([M(1.5,.24,.8,0,0,0),M(1.3,.04,.04,0,.12,.41)]):r==="internet"?new xi(3.2,2):M(1,1,1)}function qo(r,e=96){const t=Math.max(8,e),s=new Float32Array(t*2*3),i=new Float32Array(t*2*3),o=new Float32Array(t*2),n=new Float32Array(t*2),a=[];for(let h=0;h<t;h+=1){const c=h/(t-1),d=r.point(c),f=r.tangent(c);for(let v=0;v<2;v+=1){const u=h*2+v;s.set(d,u*3),i.set(f,u*3),o[u]=v===0?-1:1,n[u]=c}if(h<t-1){const v=h*2;a.push(v,v+1,v+2,v+1,v+3,v+2)}}const l=new ge;return l.setAttribute("position",new I(s,3)),l.setAttribute("aTangent",new I(i,3)),l.setAttribute("aSide",new I(o,1)),l.setAttribute("aU",new I(n,1)),l.setIndex(a),l.computeBoundingSphere(),l}class Zo{constructor(e){this.world=e,this.group=new X,this.group.name="effects",e.engine.scene.add(this.group),this.active=[],this.rng=Xo(7),this.circle=new wi(1,64),this.packetGeo=new qt(.28,0),this.cubeGeo=new bt(.22,.22,.22),this.frameGeo=new _e(.9,.6),this.counts={spawned:0}}get particles(){return this.world.particles}color(e){return this.world.colors[e]||this.world.colors.conduit}get reduced(){return this.world.engine.reducedMotion}add(e){return this.active.push(e),this.counts.spawned+=1,e}trail(e,{color:t="happened",speed:s=1,thin:i=!1,result:o="success"}={}){if(!e||e.length<2)return null;const n=Me(e,{kind:"catmull",samples:10}),a=qo(n,Math.min(240,Math.max(32,Math.round(n.length*3)))),l=to(this.color(t));l.uniforms.uWidth.value=i?.09:.2,l.uniforms.uTail.value=Math.min(.6,9/Math.max(n.length,1));const h=new _(a,l);h.renderOrder=6,h.frustumCulled=!1,this.group.add(h);const c=this.reduced?.01:Math.max(.6,Math.min(3.2,n.length/(22*s))),d=o==="blocked"?.94:1;let f=0,v=1;const u=n.point(0),m=this;return this.add({kind:"trail",path:n,update(p){f+=p;const g=Math.min(1,f/c)*d;if(l.uniforms.uHead.value=g+(g>=d?(f-c)*.4:0),g<d&&!m.reduced&&m.rng()<.6){const y=n.point(g);m.particles.emitOne(y,[(m.rng()-.5)*.6,m.rng()*.6,(m.rng()-.5)*.6],{life:.5,size:.16,kind:$.spark})}return f>c&&(v-=p*.9,l.uniforms.uFade.value=Math.max(0,v)),u.splice(0,3,...n.point(Math.min(1,g))),v>0},dispose(){h.removeFromParent(),a.dispose(),l.dispose()}})}shockwave(e,{color:t="happened",size:s=6,duration:i=1.1}={}){const o=Yi(this.color(t)),n=new _(this.circle,o);n.rotation.x=-Math.PI/2,n.position.set(e[0],.06,e[2]),n.scale.setScalar(s),n.renderOrder=4,this.group.add(n);let a=0;const l=this.reduced?.4:i;return this.add({kind:"shockwave",update(h){return a+=h,o.uniforms.uProgress.value=Math.min(1,a/l),a<l},dispose(){n.removeFromParent(),o.dispose()}})}burst(e,{color:t="happened",count:s=50,kind:i=$.spark,speed:o=4}={}){this.reduced&&(s=Math.round(s/4));const n=this.world.engine.quality.particles;return this.particles.burst([e[0],e[1]+1,e[2]],{count:Math.min(s,Math.round(n/20)),kind:i,speed:o,rng:this.rng}),null}packet(e,{encrypted:t=!0,tampered:s=!1}={}){if(!e||e.length<2)return null;const i=Me(e,{kind:"catmull",samples:8}),o=this.color(s?"happened":t?"encrypted":"conduit"),n=new V({color:o,emissive:o,emissiveIntensity:2.4,metalness:.3,roughness:.3}),a=eo(n,this.color("happened")),l=new _(this.packetGeo,n);l.renderOrder=7,this.group.add(l);const h=this.reduced?.4:Math.max(.8,Math.min(3.5,i.length/16)),c=s?.5:2;let d=0,f=!1;const v=this;return this.add({kind:"packet",update(u){d+=u;const m=Math.min(1,d/h);if(!f){const p=i.point(Math.min(m,c));l.position.set(p[0],p[1],p[2]),l.rotation.y+=u*4,l.rotation.x+=u*2.5,!v.reduced&&v.rng()<.7&&v.particles.emitOne(p,[0,.25,0],{life:.7,size:.34,kind:t?$.lock:$.spark})}return m>=c&&!f&&(f=!0,v.particles.burst(i.point(c),{count:36,speed:3.2,kind:$.shard,size:.3,rng:v.rng}),v.world.engine.pulseAberration(.8)),f?(a.uDissolve.value=Math.min(1,a.uDissolve.value+u*1.4),a.uDissolve.value<1):m<1},dispose(){l.removeFromParent(),n.dispose()}})}exfil(e,{megabytes:t=0}={}){if(!e||e.length<2)return null;const s=Me(e,{kind:"catmull",samples:8}),i=s.sample(32),o=Math.min(120,30+Math.round(t/8));this.particles.stream(i,{count:o,duration:2.2,life:.55,size:.3,kind:$.exfil,rng:this.rng});const n=this.color("happened"),a=new V({color:n,emissive:n,emissiveIntensity:1.8}),l=Array.from({length:4},()=>{const c=new _(this.cubeGeo,a);return this.group.add(c),c});let h=0;return this.add({kind:"exfil",update(c){return h+=c,l.forEach((d,f)=>{const v=(h*.45+f*.18)%1,u=s.point(v);d.position.set(u[0],u[1],u[2]),d.rotation.y+=c*3}),h<3.2},dispose(){l.forEach(c=>c.removeFromParent()),a.dispose()}})}image(e,{detected:t=!1}={}){if(!e||e.length<2)return null;const s=Me(e,{kind:"catmull",samples:8}),i=this.color(t?"detected":"happened"),o=new U({color:i,transparent:!0,opacity:.85,side:De}),n=new _(this.frameGeo,o),a=new ft(new bi(this.frameGeo),new mt({color:this.color("encrypted")}));n.add(a),this.group.add(n);let l=0;const h=this.reduced?.4:2.4;return this.add({kind:"image",update(c){l+=c;const d=s.point(Math.min(1,l/h));return n.position.set(d[0],d[1]+.4,d[2]),n.lookAt(n.position.x,n.position.y,n.position.z+1),n.rotation.y=l*2,l<h+.2},dispose(){n.removeFromParent(),a.geometry.dispose(),a.material.dispose(),o.dispose()}})}scan(e){this.shockwave(e,{color:"conduit",size:4.5,duration:1.6});const t=new U({color:this.color("conduit"),transparent:!0,opacity:.25,side:De,depthWrite:!1,blending:Q()}),s=new _(new _e(2.6,2.6),t);s.position.set(e[0],1.3,e[2]),this.group.add(s);let i=0;return this.add({kind:"scan",update(o){return i+=o,s.rotation.y=i*6,t.opacity=.25*(1-i/1.2),i<1.2},dispose(){s.removeFromParent(),s.geometry.dispose(),t.dispose()}})}rings(e,{color:t="defended",count:s=3}={}){const i=new U({color:this.color(t),transparent:!0,opacity:.9,blending:Q(),depthWrite:!1}),o=new ve(.9,.04,6,40),n=Array.from({length:s},(l,h)=>{const c=new _(o,i);return c.rotation.x=Math.PI/2,c.position.set(e[0],.2+h*.3,e[2]),this.group.add(c),c});let a=0;return this.add({kind:"rings",update(l){return a+=l,n.forEach((h,c)=>{h.position.y=e[1]+.2+c*.35+a*1.8,h.scale.setScalar(1+a*.4)}),i.opacity=Math.max(0,.9-a*.6),a<1.5},dispose(){n.forEach(l=>l.removeFromParent()),o.dispose(),i.dispose()}})}update(e){this.active=this.active.filter(t=>{let s=!1;try{s=t.update(e)}catch{s=!1}return s||t.dispose(),s})}clear(){this.active.forEach(e=>e.dispose()),this.active=[]}dispose(){this.clear(),this.circle.dispose(),this.packetGeo.dispose(),this.cubeGeo.dispose(),this.frameGeo.dispose(),this.group.removeFromParent()}}function Xo(r){let e=r>>>0;return()=>{e=e+1831565813>>>0;let t=e;return t=Math.imul(t^t>>>15,t|1),t^=t+Math.imul(t^t>>>7,t|61),((t^t>>>14)>>>0)/4294967296}}const Ts={selected:100,hovered:90,compromised:80,target:75,shadowed:70,decoy:65,forecast:60,crown:50,contained:45,detected:40,infra:20,host:10},Yo=new Set(["selected","hovered","compromised","target","shadowed","crown"]),kn=[{id:"smart",label:"Smart",text:"The most important labels, about six at a time, placed so they never overlap. Selected, compromised, shadowed and target hosts always show."},{id:"all",label:"All",text:"Every label, placed to overlap as little as possible."},{id:"none",label:"None",text:"No labels except the host you select or point at."}],Jo=6;function ks(r,e="smart"){return r.selected?"selected":r.hovered?"hovered":e==="none"?null:r.state==="compromised"?"compromised":r.state==="shadowed"?"shadowed":r.decoy?"decoy":r.forecast?"forecast":r.crown?"crown":r.state==="contained"?"contained":r.detected?"detected":e==="all"||r.near?r.infra?"infra":"host":null}function Cs(r,e,t){return r.x<e.x+e.w+t&&r.x+r.w+t>e.x&&r.y<e.y+e.h+t&&r.y+r.h+t>e.y}function en(r,e){const t=r/2+10,s=e+6;return[[0,0],[t,0],[-t,0],[0,-s],[t,-s],[-t,-s],[t+6,e+4],[-t-6,e+4],[0,e+30],[0,-2*s],[t,-2*s],[-t,-2*s]]}function tn(r,{width:e,height:t,budget:s=Jo,mode:i="smart",obstacles:o=[],pad:n=3}={}){const a=i==="all"?1/0:s,l=[...r].sort((f,v)=>(Ts[v.reason]||0)-(Ts[f.reason]||0)||(f.order??0)-(v.order??0)||String(f.key).localeCompare(String(v.key))),h=[],c=new Map;let d=0;for(const f of l){const v=Yo.has(f.reason),u={visible:!1,x:0,y:0,dx:0,dy:0,leader:null};if(!(f.x>=-20&&f.y>=-20&&f.x<=e+20&&f.y<=t+20)||!v&&d>=a||!(f.w>0&&f.h>0)){c.set(f.key,u);continue}let p=null;for(const[y,w]of en(f.w,f.h)){const x={x:f.x+y-f.w/2,y:f.y+w-f.h,w:f.w,h:f.h};if(!(x.x<0||x.y<0||x.x+x.w>e||x.y+x.h>t)&&!o.some(b=>Cs(x,b,0))&&!h.some(b=>Cs(x,b,n))){p={rect:x,dx:y,dy:w};break}}if(!p&&(v||i==="all")){const y={x:Math.min(Math.max(0,f.x-f.w/2),Math.max(0,e-f.w)),y:Math.min(Math.max(0,f.y-f.h),Math.max(0,t-f.h)),w:f.w,h:f.h};p={rect:y,dx:y.x-(f.x-f.w/2),dy:y.y-(f.y-f.h)}}if(!p){c.set(f.key,u);continue}h.push(p.rect),d+=1;const g=Math.hypot(p.dx,p.dy)>6;c.set(f.key,{visible:!0,x:p.rect.x,y:p.rect.y,dx:p.dx,dy:p.dy,leader:g?sn(f.x,f.y,p.rect):null})}return c}function sn(r,e,t){const s=Math.max(t.x,Math.min(r,t.x+t.w)),i=Math.max(t.y,Math.min(e,t.y+t.h));return{x1:r,y1:e,x2:s,y2:i}}function on(r){return Math.max(.82,Math.min(1.06,62/Math.max(r,1)))}function nn(r,e=16,t=34){if(r<=e)return 0;if(r>=t)return 1;const s=(r-e)/(t-e);return s*s*(3-2*s)}const Ns=1,an=1,ht=4,rn=50;function qe(){return{version:Ns,zones:{},nodes:{},locked:!1}}function Qe(r){const e=qe();if(!r||typeof r!="object"||r.version!==Ns)return e;const t=s=>Object.fromEntries(Object.entries(s&&typeof s=="object"?s:{}).filter(([,i])=>Array.isArray(i)&&i.length===2&&i.every(o=>Number.isFinite(o)&&Math.abs(o)<1e4)).map(([i,o])=>[i,[Number(o[0]),Number(o[1])]]));return e.zones=t(r.zones),e.nodes=t(r.nodes),e.locked=!!r.locked,e}function ln(r){return!r||!Object.keys(r.zones||{}).length&&!Object.keys(r.nodes||{}).length}function xt(r,e=an){return Math.round(r/e)*e}function Cn(r){return`precog.range.layout.${(r==null?void 0:r.preset)||"custom"}.${(r==null?void 0:r.seed)??0}`}function cn(r){return{districts:r.districts.map(e=>({...e,center:[...e.center],size:[...e.size]})),nodes:Object.fromEntries(Object.entries(r.nodes).map(([e,t])=>[e,{...t,position:[...t.position],rackBase:t.rackBase?[...t.rackBase]:t.rackBase}])),bounds:{...r.bounds,center:[...r.bounds.center]}}}function hn(r){const e=Object.values(r.nodes).map(i=>i.position[0]).concat(r.districts.flatMap(i=>[i.center[0]-i.size[0]/2,i.center[0]+i.size[0]/2])),t=Object.values(r.nodes).map(i=>i.position[2]).concat(r.districts.flatMap(i=>[i.center[1]-i.size[1]/2,i.center[1]+i.size[1]/2])),s={minX:Math.min(...e),maxX:Math.max(...e),minZ:Math.min(...t),maxZ:Math.max(...t)};return s.center=[(s.minX+s.maxX)/2,0,(s.minZ+s.maxZ)/2],s.radius=Math.hypot(s.maxX-s.minX,s.maxZ-s.minZ)/2,s}function Jt(r,e){return Object.values(r.nodes).filter(t=>t.zone===e&&(t.kind==="host"||t.type==="switch")).map(t=>t.id)}function es(r,e){var s;const t=cn(r);if(ln(e))return t;for(const i of t.districts){const o=(s=e.zones)==null?void 0:s[i.id];if(!o)continue;const n=o[0]-i.center[0],a=o[1]-i.center[1];i.center=[o[0],o[1]];for(const l of Jt(t,i.id)){const h=t.nodes[l];h.position[0]+=n,h.position[2]+=a,h.rackBase&&(h.rackBase[0]+=n,h.rackBase[2]+=a)}}for(const[i,o]of Object.entries(e.nodes||{})){const n=t.nodes[i];!n||n.rack||(n.position[0]=o[0],n.position[2]=o[1])}return t.bounds=hn(t),t}function En(r,e,t,[s,i],{grid:o=0}={}){const n=e.nodes[t];if(!n||n.rack)return r;const a=Qe(r);return a.nodes[t]=o?[xt(s,o),xt(i,o)]:[le(s),le(i)],a}function An(r,e,t,[s,i],{grid:o=0}={}){const n=es(e,r),a=n.districts.find(f=>f.id===t);if(!a)return r;const l=o?[xt(s,o),xt(i,o)]:[le(s),le(i)],h=l[0]-a.center[0],c=l[1]-a.center[1],d=Qe(r);d.zones[t]=l;for(const f of Jt(n,t))d.nodes[f]&&(d.nodes[f]=[le(d.nodes[f][0]+h),le(d.nodes[f][1]+c)]);return d}function un(r,e,t){return Math.abs(r.center[0]-e.center[0])<(r.size[0]+e.size[0])/2+t&&Math.abs(r.center[1]-e.center[1])<(r.size[1]+e.size[1])/2+t}function Pn(r,e){const s=es(r,e).districts.map(n=>({id:n.id,center:[...n.center],size:n.size})).sort((n,a)=>n.id.localeCompare(a.id)),i=[];for(const n of s){for(let a=0;a<400;a+=1){const l=i.find(d=>un(d,n,ht));if(!l)break;const h=(l.size[0]+n.size[0])/2+ht-Math.abs(l.center[0]-n.center[0]),c=(l.size[1]+n.size[1])/2+ht-Math.abs(l.center[1]-n.center[1]);a>=40?n.center[0]=l.center[0]+(l.size[0]+n.size[0])/2+ht+.01:h<=c?n.center[0]+=(n.center[0]>=l.center[0]?1:-1)*(h+.01):n.center[1]+=(n.center[1]>=l.center[1]?1:-1)*(c+.01)}i.push(n)}const o=qe();o.locked=!!(e!=null&&e.locked);for(const n of s)o.zones[n.id]=[le(n.center[0]),le(n.center[1])];for(const[n,a]of Object.entries((e==null?void 0:e.nodes)||{})){const l=r.nodes[n];l&&l.kind==="infra"&&l.type!=="switch"&&(o.nodes[n]=[...a])}return o}function zn(r=qe(),e=rn){let t=[JSON.stringify(Qe(r))],s=0;return{push(i){const o=JSON.stringify(Qe(i));return o===t[s]?!1:(t=t.slice(0,s+1),t.push(o),t.length>e+1&&(t=t.slice(t.length-(e+1))),s=t.length-1,!0)},undo(){return s>0&&(s-=1),JSON.parse(t[s])},redo(){return s<t.length-1&&(s+=1),JSON.parse(t[s])},reset(i){t=[JSON.stringify(Qe(i))],s=0},get canUndo(){return s>0},get canRedo(){return s<t.length-1},get size(){return t.length-1}}}function le(r){return Math.round(r*100)/100}const dn=new Set(["initial_access","exploit","lateral_move","brute_force"]);function Rn(r){return r?r.actor==="precog"?"predicted":r.actor==="defender"?"defended":r.actor==="attacker"?r.result==="blocked"||r.result==="redirected"?"defended":"happened":"neutral":"neutral"}function fn(r){if(!r||typeof r!="object")return[];const e=[],t=Array.isArray(r.path)?r.path:[],s=Array.isArray(r.links)?r.links:[],i=r.detail||{},{action:o,result:n,actor:a}=r;if(a==="attacker"){if(o==="scan")return e.push({type:"scan",at:r.target||r.source,result:n}),t.length>1&&e.push({type:"trail",path:t,links:s,color:"happened",speed:1.6,result:n,thin:!0}),e;if(o==="persist")return[{type:"anchor",at:r.target,color:"happened"}];if(o==="send_encrypted"){const l=i.packet||{};return[{type:"packet",path:t,links:s,encrypted:!0,tampered:!!l.tampered,color:l.tampered?"defended":"happened",bytes:l.bytes||0}]}return o==="hide_in_image"?(e.push({type:"image",path:t,links:s,detected:n==="detected",blocked:n==="blocked"}),n==="detected"&&e.push({type:"alert",at:r.source,color:"detected"}),e):o==="exfiltrate"?n==="blocked"?[{type:"shockwave",at:r.source,color:"defended"}]:[{type:"exfil",path:t,links:s,from:r.source,megabytes:i.megabytes||0,detected:!!i.detected}]:(dn.has(o)&&(t.length>1&&e.push({type:"trail",path:t,links:s,color:"happened",result:n,speed:1}),n==="success"?(e.push({type:"impact",at:r.target,color:"happened"}),e.push({type:"shockwave",at:r.target,color:"happened"}),e.push({type:"focus",at:r.target})):n==="blocked"?(e.push({type:"shield-hit",at:r.target,color:"defended"}),e.push({type:"shockwave",at:r.target,color:"defended"})):n==="redirected"?e.push({type:"twin-hit",at:r.target,color:"defended"}):n==="detected"?e.push({type:"alert",at:r.target,color:"detected"}):e.push({type:"fizzle",at:r.target})),e)}if(a==="defender"){if(n!=="success")return[];switch(o){case"contain":return[{type:"shield",at:r.target},{type:"shockwave",at:r.target,color:"defended"}];case"shadow":return[{type:"twin",at:r.target}];case"cut_channel":return[{type:"cut",links:s.length?s:[r.target]}];case"isolate_zone":return[{type:"dome",zone:r.target}];case"rotate_keys":return[{type:"rotate",links:s}];case"patch":return[{type:"patch",at:r.target}];case"deploy_decoy":return[{type:"decoy",at:r.target,host:i.host||null}];case"inspect":return[{type:"inspect",links:s,at:r.target}];default:return[]}}return a==="precog"?o==="forecast"?[{type:"forecast",from:r.source,targets:i.targets||[],forecastId:i.forecast_id||null}]:[{type:"forecast-resolve",hit:n==="hit",at:r.target}]:a==="system"&&o==="game_over"?[{type:"outcome",status:r.result,text:r.summary}]:e}const mn={wan:.13,trunk:.1,uplink:.075,access:.045},pn={wan:.22,trunk:.2,uplink:.16,access:.1},ut=new F().makeScale(0,0,0);class vn extends Ri{constructor(e){super(),this.path=e}getPoint(e,t=new D){const s=this.path.point(e);return t.set(s[0],s[1],s[2])}}class Ln{constructor(e,t,{onLabelClick:s}={}){this.engine=e,this.colors=t,this.light=!!t.light,this.theme=t.scene||Us(t),Zi(this.theme.blending),this.onLabelClick=s,this.root=new X,this.root.name="world",e.scene.add(this.root),this.static=new X,this.static.name="static",this.root.add(this.static),this.dynamic=new X,this.dynamic.name="dynamic",this.root.add(this.dynamic),this.network=null,this.layout=null,this.session=null,this.selection=null,this.hover=null,this.instancing=!0,this.materialModel="pbr",this.labelMode="smart",this.arrangement=qe(),this.smart=new Set,this.zoneTexts=[],this.leaders=document.createElementNS("http://www.w3.org/2000/svg","svg"),this.leaders.setAttribute("class","rng-leaders"),this.leaders.setAttribute("aria-hidden","true"),e.labels.domElement.append(this.leaders),this._leaderMarkup="",this.persistent=new Map,this.labels=new Map,this.forecastOverride=null,this.showBounds=!1,this.lodCounts={high:0,low:0},this.time=0,this._lodTimer=0,this._buildEnvironment(),this.particles=new Oo(t,e.quality.particles*2,e.renderer.getPixelRatio()),e.scene.add(this.particles.points),this.effects=new Zo(this),e.on("debugview",i=>this.applyDebugView(i)),e.on("quality",i=>this._onQuality(i))}_buildEnvironment(){const{scene:e}=this.engine,t=this.colors,s=new Mi(this.engine.renderer);this.envMap=s.fromScene(new Fo,.04).texture,s.dispose(),e.environment=this.envMap,e.environmentIntensity=this.theme.environment,this.sky=new _(new je(900,32,16),so(t.skyTop,t.skyHorizon,!this.light)),this.sky.name="sky",this.sky.frustumCulled=!1,e.add(this.sky),e.fog=new _i(t.skyHorizon.clone(),.0042*this.theme.fogScale),this.ambient=new Si(t.skyHorizon.clone().lerp(new z(1,1,1),.35),t.ground,this.theme.hemisphere),this.ambient.name="ambient-hemisphere",e.add(this.ambient);const i=new ls(new z(1,1,1),this.theme.key);i.name="key-light",i.position.set(40,70,30),i.castShadow=this.engine.quality.shadows,i.shadow.mapSize.set(this.engine.quality.shadowMapSize,this.engine.quality.shadowMapSize),i.shadow.bias=-4e-4,i.shadow.normalBias=.03,i.shadow.radius=4,e.add(i),e.add(i.target),this.keyLight=i,this.engine.keyLight=i;const o=new ls(t.conduit,this.theme.rim);o.position.set(-50,20,-40),o.name="rim-light",e.add(o),this.rimLight=o,this.spot=new Di(new z(1,1,1),0,40,Math.PI/9,.45,1.2),this.spot.name="selection-spotlight",this.spot.castShadow=!1,e.add(this.spot),e.add(this.spot.target),this.breachLights=Array.from({length:4},(n,a)=>{const l=new Rs(t.happened,0,9,1.6);return l.name=`breach-light-${a}`,e.add(l),l}),this._buildGround()}_buildGround(){var i,o,n,a,l,h;(i=this.ground)==null||i.removeFromParent(),(n=(o=this.ground)==null?void 0:o.geometry)==null||n.dispose(),(a=this.ground)!=null&&a.dispose?this.ground.dispose():(h=(l=this.ground)==null?void 0:l.material)==null||h.dispose();const e=1200,t=new _e(e,e);let s;if(this.engine.quality.reflections){const c={...$e,uniforms:H.clone($e.uniforms)};s=new _t(t,{clipBias:.003,textureWidth:1024,textureHeight:1024,color:new z(1,1,1),shader:c}),s.material.uniforms.uGround.value.copy(this.colors.ground),s.material.uniforms.uGrid.value.copy(this.colors.grid),s.material.uniforms.uReflect.value=this.theme.reflect}else s=new _(t,io(this.colors));s.rotation.x=-Math.PI/2,s.name="ground",s.receiveShadow=!0,this.engine.scene.add(s),this.ground=s,this.shadowCatcher||(this.shadowCatcher=new _(new _e(e,e),new Ti({opacity:this.theme.shadowOpacity})),this.shadowCatcher.rotation.x=-Math.PI/2,this.shadowCatcher.position.y=.01,this.shadowCatcher.receiveShadow=!0,this.shadowCatcher.name="shadow-catcher",this.engine.scene.add(this.shadowCatcher))}_onQuality(e){this._buildGround(),this.particles.material.uniforms.uPixelRatio.value=this.engine.renderer.getPixelRatio(),this._refreshLabels()}build(e){this.clearNetwork(),this.network=e,this.baseLayout=Vo(e),this.layout=es(this.baseLayout,this.arrangement),this.hostsById=Object.fromEntries(e.hosts.map(h=>[h.id,h])),this.infraById=Object.fromEntries((e.infra||[]).map(h=>[h.id,h])),this._buildDistricts(),this._buildHosts(),this._buildRacks(),this._buildInfra(),this._buildConduits(),this._buildMarkers(),this.particles.ambient(this.layout.bounds,Math.round(this.engine.quality.particles/24));const{minX:t,maxX:s,minZ:i,maxZ:o}=this.layout.bounds,n=Math.max(s-t,o-i),a=this.keyLight.shadow.camera;a.left=-n*.7,a.right=n*.7,a.top=n*.7,a.bottom=-n*.7,a.near=1,a.far=260,a.updateProjectionMatrix();const l=this.layout.bounds.center;return this.keyLight.position.set(l[0]+45,80,l[2]+35),this.keyLight.target.position.set(l[0],0,l[2]),this.engine.scene.fog.density=Math.min(.006,.9/Math.max(n,60))*this.theme.fogScale,this.layout}setArrangement(e){this.arrangement=e||qe()}canMove(e){var s;const t=(s=this.layout)==null?void 0:s.nodes[e];return!!(t&&!t.rack&&!(t.kind==="infra"&&t.type==="switch"))}groundPosition(e){var s;const t=(s=this.layout)==null?void 0:s.nodes[e];return t?[t.position[0],t.position[2]]:null}zoneCenter(e){var s;const t=(s=this.layout)==null?void 0:s.districts.find(i=>i.id===e);return t?[...t.center]:null}previewMove(e,t,s){var d,f,v;const i=this.hostLayer,o=new F,n={},a=!e;if(a)for(const u of Object.keys(this._previewed||{}))n[u]=this.groundPosition(u);else if(e==="node")n[t]=s;else{const u=this.layout.districts.find(g=>g.id===t);if(!u)return;const m=s[0]-u.center[0],p=s[1]-u.center[1];for(const g of Jt(this.layout,t)){const y=this.layout.nodes[g].position;n[g]=[y[0]+m,y[2]+p]}for(const g of[`district-${t}`,`district-edge-${t}`,`zone-text-${t}`]){const y=this.static.getObjectByName(g);y&&(y.userData.home=y.userData.home||y.position.clone(),y.position.set(y.userData.home.x+m,y.userData.home.y,y.userData.home.z+p))}}if(a)for(const u of this.static.children)u.userData.home&&(u.position.copy(u.userData.home),delete u.userData.home);for(const[u,m]of Object.entries(n)){if(!m)continue;const p=this.layout.nodes[u],g=p.position[1],y=i==null?void 0:i.entries[u];if(y&&this.instancing){for(const x of i.meshes)x.userData.type===y.type&&(o.makeTranslation(m[0],g,m[1]),x.setMatrixAt(y.index,x.userData.lod===y.lod?o:ut),x.instanceMatrix.needsUpdate=!0);o.makeTranslation(m[0],g+.16,m[1]),g<=.5&&i.halo.setMatrixAt(y.halo,o),i.halo.instanceMatrix.needsUpdate=!0}else y!=null&&y.mesh&&y.mesh.position.set(m[0],g,m[1]);const w=(this.infraMeshes||[]).find(x=>x.userData.id===u);w&&w.position.set(m[0],w.position.y,m[1]);for(const x of[`host:${u}`,`infra:${u}`]){const b=this.labels.get(x);b&&(b.userData.home=b.userData.home||b.position.clone(),b.position.set(m[0]+(b.userData.home.x-p.position[0]),b.userData.home.y,m[1]+(b.userData.home.z-p.position[2])),a&&(b.position.copy(b.userData.home),delete b.userData.home))}}if(this._previewed=a?null:{...this._previewed||{},...Object.fromEntries(Object.keys(n).map(u=>[u,!0]))},(d=this.previewLines)==null||d.removeFromParent(),(f=this.previewLines)==null||f.geometry.dispose(),(v=this.previewLines)==null||v.material.dispose(),this.previewLines=null,this.conduits&&(this.conduits.material.uniforms.uIntensity.value=a?this.theme.conduitIntensity:this.theme.conduitIntensity*.35),a)return;const l=u=>{const m=n[u]||this.groundPosition(u),p=this.layout.nodes[u];return m&&p?[m[0],p.position[1]+.6,m[1]]:null},h=[];for(const u of this.network.links||[]){if(!n[u.a]&&!n[u.b])continue;const m=l(u.a),p=l(u.b);m&&p&&h.push(...m,...p)}if(!h.length)return;const c=new ge;c.setAttribute("position",new Bt(h,3)),this.previewLines=new ft(c,new mt({color:this.colors.conduit,transparent:!0,opacity:.9,depthTest:!1})),this.previewLines.renderOrder=20,this.previewLines.name="arrange-preview-links",this.dynamic.add(this.previewLines)}clearNetwork(){var t,s;this.previewLines=null,this._previewed=null,(t=this.effects)==null||t.clear();for(const i of this.persistent.values())i.dispose();this.persistent.clear();for(const i of this.labels.values())i.removeFromParent(),i.element.remove();this.labels.clear(),this.smart.clear();for(const i of this.zoneTexts)(s=i.material.map)==null||s.dispose();this.zoneTexts=[];const e=i=>{i.traverse(o=>{var a;o.isCSS2DObject&&o.element.remove(),o.geometry&&!((a=o.geometry.userData)!=null&&a.shared)&&o.geometry.dispose(),(o.material?Array.isArray(o.material)?o.material:[o.material]:[]).forEach(l=>l.dispose())}),i.clear()};e(this.static),e(this.dynamic),this.hostLayer=null}nodePosition(e,t=0){var o,n;const s=(o=this.layout)==null?void 0:o.nodes[e];if(!s)return null;const i=s.kind==="host"?s.rack?.25:Wo((n=this.hostsById[e])==null?void 0:n.type):s.type==="internet"?0:s.type==="firewall"?1.7:.5;return[s.position[0],s.position[1]+i*t,s.position[2]]}_buildDistricts(){const e=this.colors;for(const t of this.layout.districts){const[s,i]=t.size,o=Wt(s,i,1.4),n=new cs(o,{depth:.3,bevelEnabled:!0,bevelSize:.12,bevelThickness:.08,bevelSegments:2,curveSegments:6});n.rotateX(-Math.PI/2);const a=e[`zone_${t.id}`]||e.conduit,l=new V({color:e.ground.clone().lerp(e.hostBody,this.theme.district.body).lerp(a,this.theme.district.zone),metalness:.3,roughness:.7}),h=new _(n,l);h.position.set(t.center[0],0,t.center[1]),h.receiveShadow=!0,h.name=`district-${t.id}`,h.userData={kind:"zone",id:t.id},this.static.add(h);const c=Wt(s+.5,i+.5,1.6);c.holes.push(Wt(s+.1,i+.1,1.45));const d=new cs(c,{depth:.06,bevelEnabled:!1,curveSegments:6});d.rotateX(-Math.PI/2);const f=new _(d,new U({color:a.clone().multiplyScalar(this.theme.gain.edge),toneMapped:!1}));f.position.set(t.center[0],.36,t.center[1]),f.name=`district-edge-${t.id}`,this.static.add(f),this._zoneText(t)}this.pickZones=this.static.children.filter(t=>{var s;return((s=t.userData)==null?void 0:s.kind)==="zone"})}_zoneText(e){const t=document.createElement("canvas");t.width=512,t.height=128;const s=t.getContext("2d"),i=getComputedStyle(document.documentElement).getPropertyValue("--font-ui").trim()||"sans-serif",o=c=>`#${c.getHexString(yt)}`;s.textAlign="center",s.textBaseline="middle","letterSpacing"in s&&(s.letterSpacing="0px"),s.fillStyle=o(this.colors.label),s.font=`600 70px ${i}`,s.fillText(String(e.name),256,46,500),s.fillStyle=o(this.colors.muted),s.font=`400 34px ${i}`,s.fillText(`${e.hostCount} host${e.hostCount===1?"":"s"}`,256,100,500);const n=new ki(t);n.colorSpace=yt,n.anisotropy=4;const a=Math.max(9,Math.min(e.size[0]+2,18)),l=a/4,h=new _(new _e(a,l),new U({map:n,transparent:!0,depthWrite:!1,toneMapped:!1}));h.rotation.x=-Math.PI/2,h.position.set(e.center[0],.06,e.center[1]+e.size[1]/2+l/2+.7),h.name=`zone-text-${e.id}`,h.userData={kind:"zone-text",id:e.id},h.renderOrder=2,this.static.add(h),this.zoneTexts.push(h)}_hostColor(e,t){var l,h;const s=this.colors,i=this.hostsById[e],o=s.hostBody.clone().lerp(s[`zone_${i==null?void 0:i.zone}`]||s.conduit,.22),n=(t==null?void 0:t.state)||"normal";if(this.debugView==="lod")return null;const a=this.theme.gain;return n==="compromised"?s.happened.clone().multiplyScalar(a.compromised):n==="contained"?s.defended.clone().multiplyScalar(a.contained):n==="shadowed"?s.shadow.clone().multiplyScalar(a.shadowed):((l=this.selection)==null?void 0:l.kind)==="host"&&this.selection.id===e?this.theme.selected(o):((h=this.hover)==null?void 0:h.kind)==="host"&&this.hover.id===e?this.theme.hover(o):o}_hostMaterial(e=null){var i;const t={vertexColors:!1},s=this.materialModel==="phong"?new Ci({...t,color:e||new z(1,1,1),specular:new z(.55,.6,.65),shininess:70,emissive:new z().setScalar(this.theme.host.emissive)}):new V({...t,color:e||new z(1,1,1),metalness:this.theme.host.metalness,roughness:this.theme.host.roughness,emissive:new z().setScalar(this.theme.host.emissive),envMapIntensity:this.theme.host.envMapIntensity});return s.onBeforeCompile=o=>{o.fragmentShader=o.fragmentShader.replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
#ifdef USE_INSTANCING_COLOR
 totalEmissiveRadiance *= vColor;
#endif`)},s.customProgramCacheKey=()=>`host-${this.materialModel}`,s.userData.base={color:s.color.clone(),specular:(i=s.specular)==null?void 0:i.clone(),metalness:s.metalness,roughness:s.roughness},s}_outlineMaterial(){const e=new U({color:this.theme.outline,side:Yt});return e.onBeforeCompile=t=>{t.vertexShader=t.vertexShader.replace("#include <begin_vertex>",`#include <begin_vertex>
 transformed = transformed * 1.04 + normal * 0.045;`)},e.customProgramCacheKey=()=>"host-outline",e}_buildHosts(){const e=[];for(const c of this.network.hosts){if(c.decoy)continue;const d=this.layout.nodes[c.id];d&&e.push({id:c.id,type:c.type,position:d.position,lod:"high"})}const t=new Map;e.forEach(c=>{t.has(c.type)||t.set(c.type,[]),t.get(c.type).push(c)});const s={entries:Object.fromEntries(e.map(c=>[c.id,c])),meshes:[],outlines:[],pick:new Map,byType:t,individual:[]},i=new F;if(this.instancing)for(const[c,d]of t)for(const f of["high","low"]){const v=we(c,f);v.userData.shared=!0;const u=new Ge(v,this._hostMaterial(),d.length);if(u.name=`hosts-${c}-${f}`,u.castShadow=f==="high",u.receiveShadow=!0,u.userData={kind:"host-instances",type:c,lod:f},d.forEach((m,p)=>{m.index=p,i.makeTranslation(m.position[0],m.position[1],m.position[2]),u.setMatrixAt(p,f==="high"?i:ut),u.setColorAt(p,this._hostColor(m.id,null))}),u.instanceMatrix.needsUpdate=!0,u.instanceColor.needsUpdate=!0,this.static.add(u),s.meshes.push(u),d.forEach(m=>s.pick.set(`${u.uuid}:${m.index}`,m.id)),this.theme.outline){const m=new Ge(v,this._outlineMaterial(),d.length);m.instanceMatrix=u.instanceMatrix,m.name=`host-outlines-${c}-${f}`,m.userData={kind:"host-outline"},this.static.add(m),s.outlines.push(m)}}else for(const c of e){const d=we(c.type,"high");d.userData.shared=!0;const f=new _(d,this._hostMaterial(this._hostColor(c.id,null)));f.material.emissive.copy(f.material.color).multiplyScalar(this.theme.host.emissive),f.position.set(...c.position),f.castShadow=!0,f.receiveShadow=!0,f.name=`host-${c.id}`,f.userData={kind:"host",id:c.id},this.static.add(f),s.individual.push(f),c.mesh=f}const o=new ve(.95,.05,6,40);o.rotateX(Math.PI/2);const n=new Ge(o,new U({toneMapped:!1}),e.length);n.name="state-halos",e.forEach((c,d)=>{c.halo=d,i.makeTranslation(c.position[0],c.position[1]+.16,c.position[2]),n.setMatrixAt(d,c.position[1]>.5?ut:i),n.setColorAt(d,this.colors.conduit.clone().multiplyScalar(.5))}),n.instanceColor.needsUpdate=!0,this.static.add(n),s.halo=n;const{center:a,radius:l}=this.layout.bounds,h=new Ls(new D(a[0],3,a[2]),l+14);for(const c of[...s.meshes,...s.outlines,n])c.boundingSphere=h.clone();this.hostLayer=s;for(const c of this.network.hosts.filter(d=>d.decoy))this._ensureDecoy(c)}_buildRacks(){const e=new Map;for(const a of Object.values(this.layout.nodes))a.rack&&a.rackBase&&e.set(a.rack,a.rackBase);if(!e.size)return;const s=Ko(8),i=new V({color:this.colors.hostBody.clone().multiplyScalar(.7),metalness:.8,roughness:.3}),o=new Ge(s,i,e.size),n=new F;[...e.values()].forEach((a,l)=>{n.makeTranslation(a[0],0,a[2]),o.setMatrixAt(l,n)}),o.castShadow=!0,o.receiveShadow=!0,o.name="rack-frames",this.static.add(o)}_buildInfra(){this.infraMeshes=[];const e=this.colors;for(const t of this.network.infra||[]){const s=this.layout.nodes[t.id];if(!s)continue;const i=Qo(t.type);let o;if(t.type==="internet"){o=new X;const n=new _(i,new U({color:e.conduit.clone().multiplyScalar(this.theme.gain.wire),wireframe:!0,transparent:!0,opacity:.55,toneMapped:!1})),a=new _(new je(2.3,32,16),new V({color:this.theme.glow?e.skyHorizon:e.conduit,emissive:e.conduit,emissiveIntensity:.55*this.theme.gain.infraEmissive,metalness:.2,roughness:.6}));o.add(n,a),o.userData.spin=n}else{const n=t.type==="firewall"?e.zone_dmz:t.type==="router"?e.zone_core:e.hostTrim;if(o=new _(i,new V({color:e.hostBody,emissive:n,emissiveIntensity:(t.type==="firewall"?.55:.35)*this.theme.gain.infraEmissive,metalness:this.theme.glow?.7:.15,roughness:this.theme.glow?.32:.6})),o.castShadow=!0,t.type==="firewall"){const a=this.layout.districts.find(l=>l.id===(t.id==="edge-fw"?"dmz":"datacenter"));a&&o.lookAt(a.center[0],0,a.center[1])}}if(o.position.set(...s.position),o.name=`infra-${t.id}`,o.userData={...o.userData,kind:"infra",id:t.id},o.traverse(n=>{n.userData.kind="infra",n.userData.id=t.id}),this.static.add(o),this.infraMeshes.push(o),t.type!=="switch"){const n=this._label(`<b>${me(t.name||t.id)}</b>`,"rng-label rng-label-infra",{kind:"infra",id:t.id});n.position.set(s.position[0],s.position[1]+(t.type==="internet"?4.2:2.3),s.position[2]),this.static.add(n),this.labels.set(`infra:${t.id}`,n),this._smartLabel(n,{kind:"infra",id:t.id})}}}_buildConduits(){const e=this.network.links||[];this.linkIndex=new Map,this.linkPaths=new Map;const t=[];if(e.forEach((l,h)=>{const c=this.nodePosition(l.a,.55),d=this.nodePosition(l.b,.55);if(!c||!d)return;const f=gs(c,d,pn[l.kind]||.12,3),v=Me(f,{kind:"catmull",samples:12});this.linkPaths.set(l.id,{path:v,a:l.a,b:l.b,kind:l.kind}),this.linkIndex.set(l.id,h);const u=Math.max(8,Math.min(64,Math.round(v.length*1.6))),m=l.kind==="access"?5:8,p=new Ei(new vn(v),u,mn[l.kind]||.06,m,!1),g=p.attributes.position.count,y=new Float32Array(g).fill(h),w=new Float32Array(g),x=new Float32Array(g).fill(v.length);for(let b=0;b<=u;b+=1)for(let C=0;C<=m;C+=1)w[b*(m+1)+C]=b/u;p.setAttribute("aLink",new I(y,1)),p.setAttribute("aU",new I(w,1)),p.setAttribute("aLen",new I(x,1)),p.deleteAttribute("uv"),t.push(p)}),!t.length)return;const s=gn(t);t.forEach(l=>l.dispose());const i=Math.max(1,e.length);this.linkData=new Float32Array(i*4),this.linkTexture=new Zt(this.linkData,i,1,Ai,As),this.linkTexture.needsUpdate=!0,e.forEach((l,h)=>{this.linkData[h*4]=l.base_load??.3});const o=Xi(this.colors,this.linkTexture,i);o.uniforms.uIntensity.value=this.theme.conduitIntensity,this.conduits=new _(s,o),this.conduits.name="conduits-merged",this.conduits.renderOrder=3,this.conduits.frustumCulled=!1,this.static.add(this.conduits);const n=[];e.forEach(l=>{const h=this.linkPaths.get(l.id);if(!h)return;const c=h.path.sample(10);for(let d=0;d<c.length-1;d+=1)n.push(...c[d],...c[d+1])});const a=new ge;a.setAttribute("position",new Bt(n,3)),this.linkProxy=new ft(a,new mt({visible:!1})),this.linkProxy.name="link-pick-proxy",this.linkProxy.userData.segmentLinks=e.filter(l=>this.linkPaths.has(l.id)).flatMap(l=>Array(9).fill(l.id)),this.static.add(this.linkProxy)}_buildMarkers(){const e=this.colors;this.attackerToken=new _(new qt(.42,0),new V({color:e.happened,emissive:e.happened,emissiveIntensity:2.2,roughness:.2,metalness:.3})),this.attackerToken.name="attacker-token",this.attackerToken.visible=!1,this.dynamic.add(this.attackerToken);const t=new ve(1.25,.05,8,64);t.rotateX(Math.PI/2),this.selectionRing=new _(t,new U({color:e.label,transparent:!0,opacity:.9,toneMapped:!1})),this.selectionRing.name="selection-ring",this.selectionRing.visible=!1,this.dynamic.add(this.selectionRing);const s=this.network.crown_jewel;if(s&&this.layout.nodes[s]){const i=this.nodePosition(s,1),o=new _(new dt(.04,.32,7,12,1,!0),new U({color:e.zone_core,transparent:!0,opacity:.2,blending:Q(),depthWrite:!1,toneMapped:!1}));o.position.set(i[0],i[1]+3.6,i[2]),o.name="crown-jewel-beacon",this.dynamic.add(o)}}_label(e,t,s){const i=document.createElement("div");i.className=t,i.innerHTML=e,s&&this.onLabelClick&&i.addEventListener("pointerdown",n=>{n.stopPropagation(),this.onLabelClick(s)});const o=new Wi(i);return o.center.set(.5,1),o}pickTargets(){const e=this.hostLayer?this.instancing?this.hostLayer.meshes:this.hostLayer.individual:[],t=[...this.persistent.values()].filter(s=>s.kind==="decoy").map(s=>s.mesh);return[...e,...t,...(this.infraMeshes||[]).flatMap(s=>s.isGroup?s.children:[s]),this.linkProxy,...this.pickZones||[]].filter(Boolean)}resolveHit(e){var s,i,o,n,a;const t=e.object;if(t.isInstancedMesh&&t.userData.kind==="host-instances"){const l=(s=this.hostLayer)==null?void 0:s.pick.get(`${t.uuid}:${e.instanceId}`);return l?{kind:"host",id:l}:null}if(t===this.linkProxy){const l=t.userData.segmentLinks[Math.floor(e.index/2)];return l?{kind:"link",id:l}:null}return((i=t.userData)==null?void 0:i.kind)==="host"||((o=t.userData)==null?void 0:o.kind)==="decoy"?{kind:"host",id:t.userData.id}:((n=t.userData)==null?void 0:n.kind)==="infra"?{kind:"infra",id:t.userData.id}:((a=t.userData)==null?void 0:a.kind)==="zone"?{kind:"zone",id:t.userData.id}:null}screenPoints(){var e;return Object.values(((e=this.layout)==null?void 0:e.nodes)||{}).filter(t=>t.kind==="host").map(t=>({id:t.id,kind:"host",...this.engine.project(this.nodePosition(t.id,.5)||t.position)}))}sync(e){var o,n;if(this.session=e,!this.hostLayer||!e)return;const t=e.hosts||{},s=this.hostLayer,i=this.colors;for(const[a,l]of Object.entries(s.entries)){const h=t[a],c=this.debugView==="lod"?l.lod==="high"?i.conduit:i.predicted:this._hostColor(a,h);if(this.instancing)for(const v of s.meshes)v.userData.type===l.type&&v.setColorAt(l.index,c);else l.mesh&&(l.mesh.material.color.copy(c),l.mesh.material.emissive.copy(c).multiplyScalar(this.theme.host.emissive));const d=(h==null?void 0:h.state)||"normal",f=d==="compromised"?i.happened:d==="contained"?i.defended:d==="shadowed"?i.shadow:h!=null&&h.detected?i.detected:i.conduit.clone().multiplyScalar(.45);s.halo.setColorAt(l.halo,f.clone().multiplyScalar(d==="normal"?1:this.theme.gain.halo))}if(s.meshes.forEach(a=>{a.instanceColor&&(a.instanceColor.needsUpdate=!0)}),s.halo.instanceColor.needsUpdate=!0,this.linkTexture){for(const[a,l]of this.linkIndex){const h=(o=e.links)==null?void 0:o[a];h&&(this.linkData[l*4]=Math.min(1,h.load??0),this.linkData[l*4+1]=h.state==="cut"?1:h.tampered?3:h.encrypted?2:0,this.linkData[l*4+3]=(((n=e.defender)==null?void 0:n.inspect_links)||[]).includes(a)?1:0)}this.linkTexture.needsUpdate=!0}this._syncPersistent(e),this._syncAttacker(e),this._syncForecast(this.forecastOverride||e.forecast),this._refreshLabels()}_syncAttacker(e){var i;const t=(i=e.attacker)==null?void 0:i.position,s=t?this.nodePosition(t,1):this.nodePosition("internet",0);this.attackerToken.visible=!!s&&e.status==="active",s&&(this.attackerTarget=[s[0],s[1]+1.4,s[2]])}_syncPersistent(e){const t=new Map,s=e.hosts||{};for(const[o,n]of Object.entries(s))this.layout.nodes[o]&&(n.decoy&&t.set(`decoy:${o}`,()=>this._decoyItem(o)),n.state==="contained"&&t.set(`shield:${o}`,()=>this._shieldItem(o)),n.state==="shadowed"&&t.set(`twin:${o}`,()=>this._twinItem(o)),n.state==="compromised"&&t.set(`breach:${o}`,()=>this._breachItem(o)),n.persistence&&t.set(`anchor:${o}`,()=>this._anchorItem(o)),n.detected&&n.state==="compromised"&&t.set(`eye:${o}`,()=>this._eyeItem(o)),(n.patched||[]).length&&t.set(`patch:${o}`,()=>this._patchItem(o)));for(const o of e.isolated_zones||[])t.set(`dome:${o}`,()=>this._domeItem(o));for(const[o,n]of this.persistent)t.has(o)||(n.dispose(),this.persistent.delete(o));for(const[o,n]of t)if(!this.persistent.has(o)){const a=n();a&&this.persistent.set(o,a)}const i=Object.entries(s).filter(([o,n])=>n.state==="compromised"&&this.layout.nodes[o]).map(([o])=>o);this.burning=i,this.breachLights.forEach((o,n)=>{const a=i[i.length-1-n];if(!a){o.intensity=0;return}const l=this.nodePosition(a,1);o.position.set(l[0],l[1]+1.2,l[2]),o.intensity=14})}_persistentMesh(e,t,s){return this.dynamic.add(e),{kind:t,mesh:e,update:s,dispose:()=>{e.removeFromParent(),e.traverse(i=>{var o;i.geometry&&!((o=i.geometry.userData)!=null&&o.shared)&&i.geometry.dispose(),i.material&&i.material.dispose()})}}}_shieldItem(e){const t=this.nodePosition(e,0),s=new _(new je(1.45,48,24,0,Math.PI*2,0,Math.PI/1.9),ms(this.colors.defended));return s.position.set(t[0],t[1],t[2]),s.name=`shield-${e}`,s.renderOrder=8,this._persistentMesh(s,"shield",(i,o)=>{s.material.uniforms.uTime.value=o})}hitShield(e){const t=this.persistent.get(`shield:${e}`);t&&(t.mesh.material.uniforms.uHit.value=this.time,t.mesh.material.uniforms.uHitDir.value.set(.3,.6,.5))}_twinItem(e){const t=this.hostsById[e],s=this.nodePosition(e,0),i=we((t==null?void 0:t.type)||"app_server","high"),o=new X,n=new _(i,ps(this.colors.shadow));n.position.set(0,2.6,0),n.scale.setScalar(1.05);const a=new _(new dt(.03,.03,2.4,6,1,!0),new U({color:this.colors.shadow,transparent:!0,opacity:.5,blending:Q(),depthWrite:!1}));a.position.y=1.5,o.add(n,a),o.position.set(s[0],s[1],s[2]),o.name=`twin-${e}`;const l=this._label("<b>Decoy twin</b><span>shadowed</span>","rng-label rng-label-twin",{kind:"host",id:e});return l.position.set(0,4.6,0),o.add(l),this._smartLabel(l,{kind:"decoy",id:e}),this._persistentMesh(o,"twin",(h,c)=>{n.material.uniforms.uTime.value=c,n.rotation.y=c*.6,n.position.y=2.6+Math.sin(c*1.4)*.12})}glitchTwin(e){const t=this.persistent.get(`twin:${e}`);if(!t)return;const s=t.mesh.children[0];s.material.uniforms.uGlitch.value=3,setTimeout(()=>{s.material&&(s.material.uniforms.uGlitch.value=.3)},1200)}_breachItem(e){const t=this.nodePosition(e,1),s=new _(new qt(.32,0),new V({color:this.colors.happened,emissive:this.colors.happened,emissiveIntensity:2.6,roughness:.15,metalness:.2}));s.position.set(t[0],t[1]+.9,t[2]),s.name=`breach-${e}`;const i=s.position.y;return this._persistentMesh(s,"breach",(o,n)=>{s.rotation.y=n*1.8,s.position.y=i+Math.sin(n*2.2+t[0])*.14})}_anchorItem(e){const t=this.nodePosition(e,0),s=new X,i=new _(new Qt(.22,1.4,6),new V({color:this.colors.happened,emissive:this.colors.happened,emissiveIntensity:1.2}));i.rotation.x=Math.PI,i.position.y=-.2;const o=new _(new ve(.55,.05,6,24),new U({color:this.colors.happened,toneMapped:!1}));return o.rotation.x=Math.PI/2,o.position.y=.05,s.add(i,o),s.position.set(t[0]+.9,t[1],t[2]+.9),s.name=`anchor-${e}`,this._persistentMesh(s,"anchor",(n,a)=>{o.scale.setScalar(1+.15*Math.sin(a*3))})}_eyeItem(e){const t=this.nodePosition(e,1),s=new _(new ve(.42,.045,6,28),new U({color:this.colors.detected,toneMapped:!1}));return s.position.set(t[0]-.8,t[1]+.5,t[2]),s.name=`detected-${e}`,this._persistentMesh(s,"eye",(i,o)=>{s.rotation.y=o*1.5})}_patchItem(e){const t=this.nodePosition(e,1),s=new bt(.5,.12,.12),i=new U({color:this.colors.defended,toneMapped:!1}),o=new X,n=new _(s,i),a=new _(s,i);return a.rotation.z=Math.PI/2,o.add(n,a),o.position.set(t[0]+.8,t[1]+.4,t[2]-.5),o.name=`patched-${e}`,this._persistentMesh(o,"patch",(l,h)=>{o.rotation.y=h})}_domeItem(e){const t=this.layout.districts.find(o=>o.id===e);if(!t)return null;const s=Math.hypot(t.size[0],t.size[1])/2+1,i=new _(new je(s,64,32,0,Math.PI*2,0,Math.PI/2),ms(this.colors.defended));return i.scale.y=.55,i.position.set(t.center[0],0,t.center[1]),i.name=`isolation-dome-${e}`,i.renderOrder=9,this._persistentMesh(i,"dome",(o,n)=>{i.material.uniforms.uTime.value=n})}_ensureDecoy(e){if(!this.layout.nodes[e.id])return;const t=`decoy:${e.id}`;this.persistent.has(t)||this.persistent.set(t,this._decoyItem(e.id))}_decoyItem(e){var a;const t=this.hostsById[e],s=(a=this.layout.nodes[e])==null?void 0:a.position;if(!t||!s)return null;const i=we(t.type,"high"),o=new _(i,ps(this.colors.defended));o.position.set(s[0],s[1],s[2]),o.name=`decoy-${e}`,o.userData={kind:"decoy",id:e};const n=this._label(`<b>${me(t.name)}</b><span>honeypot</span>`,"rng-label rng-label-twin",{kind:"host",id:e});return n.position.set(0,2.4,0),o.add(n),this._smartLabel(n,{kind:"decoy",id:e}),this._persistentMesh(o,"decoy",(l,h)=>{o.material.uniforms.uTime.value=h})}setForecastOverride(e){var t;this.forecastOverride=e,this._syncForecast(e||((t=this.session)==null?void 0:t.forecast))}_syncForecast(e){const t=e?`${e.forecast_id}:${e.status}`:null;if(this._forecastKey===t||(this._forecastKey=t,this.forecastGroup&&(this.forecastGroup.traverse(o=>{var n,a;o.isCSS2DObject&&o.element.remove(),(n=o.geometry)==null||n.dispose(),(a=o.material)==null||a.dispose()}),this.forecastGroup.removeFromParent(),this.forecastGroup=null),!e||e.status!=="pending"&&!this.forecastOverride))return;const s=this.nodePosition(e.from_host,1);if(!s)return;const i=new X;i.name=`forecast-${e.forecast_id}`,this.cones=[];for(const o of e.targets||[]){const n=this.nodePosition(o.host_id,1);if(!n)continue;const a=new D(s[0],s[1]+.6,s[2]),l=new D(n[0],n[1]+.3,n[2]),h=a.distanceTo(l),c=new dt(.12,.35+1.1*o.confidence,h,32,1,!0),d=Ji(this.colors.predicted);d.uniforms.uConfidence.value=o.confidence;const f=new _(c,d);f.position.copy(a).add(l).multiplyScalar(.5),f.quaternion.setFromUnitVectors(new D(0,1,0),a.clone().sub(l).normalize()),f.renderOrder=7,i.add(f),this.cones.push(f);const v=new _(new ve(1.1,.05+.08*o.confidence,6,48),new U({color:this.colors.predicted,transparent:!0,opacity:.4+o.confidence*.6,toneMapped:!1}));v.rotation.x=Math.PI/2,v.position.set(n[0],n[1]+.2,n[2]),i.add(v);const u=this.hostsById[o.host_id],m=this._label(`<b>${Math.round(o.confidence*100)}%</b><span>#${o.rank} ${me((u==null?void 0:u.name)||o.host_id)}</span>`,`rng-label rng-label-forecast rank-${o.rank}`,{kind:"host",id:o.host_id});m.position.set(n[0],n[1]+2.4,n[2]),i.add(m),this._smartLabel(m,{kind:"forecast",id:o.host_id,rank:o.rank})}this.forecastGroup=i,this.forecastBorn=this.time,this.dynamic.add(i)}pointsFor(e){const t=(e.path||[]).filter(o=>this.layout.nodes[o]),s=e.links||[],i=[];for(let o=0;o<t.length-1;o+=1){const n=t[o],a=t[o+1],l=s.find(d=>{const f=this.linkPaths.get(d);return f&&(f.a===n&&f.b===a||f.a===a&&f.b===n)}),h=l?this.linkPaths.get(l):null;let c;h?(c=h.path.sample(10),h.a!==n&&c.reverse()):c=gs(this.nodePosition(n,.6),this.nodePosition(a,.6),.2,4),i.length&&c.shift(),i.push(...c)}return i}playEvent(e){for(const t of fn(e)){const s=t.at?this.nodePosition(t.at,1):null;switch(t.type){case"trail":this.effects.trail(this.pointsFor(t),{color:t.color,speed:t.speed,thin:t.thin,result:t.result});break;case"impact":s&&(this.effects.burst(s,{count:70}),this.engine.pulseAberration(1));break;case"shockwave":s&&this.effects.shockwave(s,{color:t.color});break;case"shield-hit":t.at&&this.hitShield(t.at),s&&this.effects.burst(s,{kind:$.shield,count:40});break;case"twin-hit":t.at&&this.glitchTwin(t.at),s&&this.effects.shockwave([s[0],0,s[2]],{color:"shadow",size:4});break;case"alert":s&&this.effects.shockwave(s,{color:"detected",size:3.5,duration:1.4});break;case"fizzle":s&&this.effects.burst(s,{count:12,speed:1.5});break;case"scan":s&&this.effects.scan(s);break;case"packet":this.effects.packet(this.pointsFor(t),{encrypted:t.encrypted,tampered:t.tampered});break;case"exfil":this.effects.exfil(this.pointsFor(t),{megabytes:t.megabytes});break;case"image":this.effects.image(this.pointsFor(t),{detected:t.detected});break;case"anchor":s&&this.effects.rings(s,{color:"happened",count:2});break;case"shield":s&&this.effects.burst(s,{kind:$.shield,count:60,speed:3});break;case"twin":s&&(this.effects.rings(s,{color:"shadow"}),this.engine.pulseAberration(.7));break;case"cut":(t.links||[]).forEach(i=>{const o=this.linkPaths.get(i);o&&this.effects.burst(o.path.point(.5),{count:40,kind:$.spark})}),this.engine.pulseAberration(.7);break;case"dome":this.engine.pulseAberration(.6);break;case"rotate":(t.links||[]).slice(0,12).forEach(i=>{const o=this.linkPaths.get(i);o&&this.effects.packet(o.path.sample(12),{encrypted:!0})});break;case"patch":s&&this.effects.rings(s,{color:"defended"});break;case"decoy":this.engine.emit("needs-network",t.at);break;case"inspect":s&&this.effects.rings(s,{color:"defended",count:2});break;case"forecast":break;case"forecast-resolve":s&&this.effects.shockwave(s,{color:t.hit?"predicted":"muted",size:5});break;case"focus":this.engine.emit("focus",t.at);break;case"outcome":this.engine.pulseAberration(1);break}}}setSelection(e){var s,i;if(this.selection=e,!this.selectionRing)return;const t=(e==null?void 0:e.kind)==="host"?this.nodePosition(e.id,0):(e==null?void 0:e.kind)==="infra"?(i=(s=this.layout)==null?void 0:s.nodes[e.id])==null?void 0:i.position:null;this.selectionRing.visible=!!t,t&&this.selectionRing.position.set(t[0],t[1]+.12,t[2]),t?(this.spot.position.set(t[0]+2,t[1]+14,t[2]+2),this.spot.target.position.set(t[0],t[1],t[2]),this.spot.intensity=70):this.spot.intensity=0,this.session&&this.sync(this.session)}setHover(e){const t=this.hover?`${this.hover.kind}:${this.hover.id}`:null,s=e?`${e.kind}:${e.id}`:null;t!==s&&(this.hover=e,this.session&&this.sync(this.session))}_smartLabel(e,t){return e.userData.smart=t,e.userData.size=null,this.smart.add(e),e}_refreshLabels(){var t;if(!this.layout)return;const e=this.session;for(const s of this.network.hosts){if(s.decoy)continue;const i=`host:${s.id}`;let o=this.labels.get(i);if(!o){o=this._label("","rng-label rng-label-host",{kind:"host",id:s.id});const d=this.nodePosition(s.id,1);o.position.set(d[0],d[1]+.55,d[2]),this.dynamic.add(o),this.labels.set(i,o),this._smartLabel(o,{kind:"host",id:s.id}),o.userData.state=null}const n=(t=e==null?void 0:e.hosts)==null?void 0:t[s.id],a=n?n.state:"normal",l=[s.crown_jewel?"crown jewel":null,n!=null&&n.detected?"detected":null,n!=null&&n.persistence?"persistent":null].filter(Boolean),h=a==="normal"&&!l.length,c=`${a}|${l.join(",")}`;o.userData.state!==c&&(o.userData.state=c,o.userData.size=null,o.element.className=`rng-label rng-label-host state-${a}${h?" is-compact":""}`,o.element.innerHTML=h?`<b>${me(s.name)}</b>`:`<b>${me(s.name)}</b><span>${me(a)}${l.length?" · "+me(l.join(" · ")):""}</span>`)}}setLabelMode(e){this.labelMode=["smart","all","none"].includes(e)?e:"smart"}_labelReason(e,t,s){var c,d,f,v;const i=this.labelMode,o=this.selection,n=this.hover,a=t<46;if(e.kind==="forecast")return i==="none"?null:e.rank===1?"target":"forecast";if(e.kind==="decoy")return i==="none"?null:"decoy";if(e.kind==="infra")return ks({selected:(o==null?void 0:o.kind)==="infra"&&o.id===e.id,hovered:(n==null?void 0:n.kind)==="infra"&&n.id===e.id,infra:!0,near:a},i);const l=(d=(c=this.session)==null?void 0:c.hosts)==null?void 0:d[e.id],h=ks({selected:(o==null?void 0:o.kind)==="host"&&o.id===e.id,hovered:(n==null?void 0:n.kind)==="host"&&n.id===e.id,state:l==null?void 0:l.state,forecast:s.has(e.id),crown:!!((f=this.hostsById[e.id])!=null&&f.crown_jewel||((v=this.network)==null?void 0:v.crown_jewel)===e.id),detected:!!(l!=null&&l.detected),near:a},i);return h==="forecast"?null:h}_readObstacles(e){const t=e.getBoundingClientRect();return[...(e.closest(".rng-app")||document).querySelectorAll('.rng-tools, .rng-corner, .rng-hint, .rng-arrange, .rng-map-heading > div:first-child, .c-map-totals, .rng-summary, .rng-app[data-focus-view="on"] :is(.rng-session-control, .rng-rail, .rng-status, .rng-inspector, .rng-timeline, .c-top-state)')].map(i=>i.getBoundingClientRect()).filter(i=>i.width>0&&i.height>0).map(i=>({x:i.left-t.left,y:i.top-t.top,w:i.width,h:i.height}))}_hostFootprints(e,t){var l;const s=this.engine.camera,i=Math.tan(gt.degToRad(s.fov/2)),o=new D,n=new D,a=[];for(const h of Object.keys(((l=this.hostLayer)==null?void 0:l.entries)||{})){const c=this.nodePosition(h,1),d=this.layout.nodes[h];if(!c||!d)continue;o.set(c[0],c[1],c[2]);const f=o.distanceTo(s.position);if(o.project(s),n.set(d.position[0],d.position[1],d.position[2]).project(s),o.z<-1||o.z>1)continue;const v=t/(2*Math.max(f,1)*i),u=Math.max(5,Math.min(70,.85*v)),m=(o.x+1)/2*e,p=(1-o.y)/2*t,g=(1-n.y)/2*t;a.push({x:m-u,y:p,w:2*u,h:Math.max(4,g-p+u*.4)})}return a}afterRender(){if(!this.layout||!this.smart.size)return;const e=this.engine.camera,t=this.engine.labels.domElement,s=t.clientWidth,i=t.clientHeight;if(!s||!i)return;this._labelFrame=(this._labelFrame||0)+1,(!this._obstacles||this._labelFrame%30===1)&&(this._obstacles=this._readObstacles(t));const o=new Set;for(const c of this.smart)c.userData.smart.kind==="forecast"&&c.parent&&o.add(c.userData.smart.id);const n=new D,a=[];for(const c of[...this.smart]){if(!c.parent){this.smart.delete(c);continue}let d=!0;for(let p=c.parent;p;p=p.parent)if(!p.visible){d=!1;break}c.getWorldPosition(n);const f=n.distanceTo(e.position),v=d?this._labelReason(c.userData.smart,f,o):null;if(c.visible=!!v,!v||(n.project(e),n.z<-1||n.z>1))continue;const u=c.element;if(!c.userData.size){const p=u.offsetWidth,g=u.offsetHeight;if(!p||!g){u.classList.add("is-culled");continue}c.userData.size={w:p,h:g}}const m=on(f);a.push({key:c.id,obj:c,reason:v,scale:m,order:c.userData.smart.rank??0,x:(n.x+1)/2*s,y:(1-n.y)/2*i,w:c.userData.size.w*m,h:c.userData.size.h*m})}const l=tn(a,{width:s,height:i,mode:this.labelMode,obstacles:[...this._obstacles,...this._hostFootprints(s,i)]});let h="";for(const c of a){const d=l.get(c.key),f=c.obj.element;if(!(d!=null&&d.visible)){f.classList.add("is-culled");continue}f.classList.remove("is-culled"),f.style.transformOrigin=`${c.x.toFixed(1)}px ${c.y.toFixed(1)}px`,f.style.scale=c.scale.toFixed(3),f.style.translate=`${d.dx}px ${d.dy}px`,d.leader&&(h+=`<line x1="${d.leader.x1.toFixed(1)}" y1="${d.leader.y1.toFixed(1)}" x2="${d.leader.x2.toFixed(1)}" y2="${d.leader.y2.toFixed(1)}"/><circle cx="${d.leader.x1.toFixed(1)}" cy="${d.leader.y1.toFixed(1)}" r="2"/>`)}h!==this._leaderMarkup&&(this._leaderMarkup=h,this.leaders.innerHTML=h),this.labelStats={candidates:a.length,shown:[...l.values()].filter(c=>c.visible).length}}setInstancing(e){this.instancing===e||!this.network||(this.instancing=e,this.rebuild())}setMaterialModel(e){this.materialModel===e||!this.network||(this.materialModel=e,this.rebuild())}rebuild(){const e=this.network,t=this.session,s=this.selection;this.build(e),t&&this.sync(t),this.setSelection(s),this.applyDebugView(this.debugView||"lit"),this.showBounds&&this.setShowBounds(!0),this.engine.emit("rebuilt")}applyDebugView(e){var i,o;this.debugView=e;const t=[];(i=this.hostLayer)==null||i.meshes.forEach(n=>t.push(n.material)),(o=this.hostLayer)==null||o.individual.forEach(n=>t.push(n.material));for(const n of t){const a=n.userData.base;a&&(n.isMeshPhongMaterial&&n.specular.copy(e==="diffuse-only"?new z(0,0,0):a.specular),n.isMeshStandardMaterial&&(n.metalness=e==="diffuse-only"||e==="specular-only"?0:a.metalness,n.roughness=e==="diffuse-only"?1:e==="specular-only"?.22:a.roughness,n.envMapIntensity=e==="diffuse-only"?0:.9),n.userData.specOnly=e==="specular-only",n.color.copy(e==="specular-only"?new z(0,0,0):a.color),n.needsUpdate=!0)}const s=e!=="ambient-only";this.keyLight.visible=s,this.rimLight.visible=s,this.breachLights.forEach(n=>{n.visible=s}),this.spot.visible=s,this.ambient.intensity=e==="ambient-only"?1.8:e==="specular-only"?0:.9,this.engine.scene.environment=e==="diffuse-only"||e==="ambient-only"?null:this.envMap,this.session&&this.sync(this.session)}setShowBounds(e){var o,n,a;if(this.showBounds=e,(o=this.boundsLines)==null||o.removeFromParent(),(n=this.boundsLines)==null||n.geometry.dispose(),(a=this.boundsLines)==null||a.material.dispose(),this.boundsLines=null,!e||!this.layout)return;const t=[],s=new Pi;for(const l of this.network.hosts){const h=this.layout.nodes[l.id];if(!h)continue;const c=we(l.type,"high");s.copy(c.boundingBox).translate(new D(...h.position));const{min:d,max:f}=s,v=[[d.x,d.y,d.z],[f.x,d.y,d.z],[f.x,f.y,d.z],[d.x,f.y,d.z],[d.x,d.y,f.z],[f.x,d.y,f.z],[f.x,f.y,f.z],[d.x,f.y,f.z]],u=[[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];for(const[m,p]of u)t.push(...v[m],...v[p])}const i=new ge;i.setAttribute("position",new Bt(t,3)),this.boundsLines=new ft(i,new mt({color:this.colors.detected,toneMapped:!1})),this.boundsLines.name="bounding-volumes",this.dynamic.add(this.boundsLines)}modelMatrixOf(e){var o,n,a;const t=(o=this.hostLayer)==null?void 0:o.entries[e];if(!t){const l=(n=this.layout)==null?void 0:n.nodes[e];return l?new F().makeTranslation(...l.position):null}if(!this.instancing)return((a=t.mesh)==null?void 0:a.matrixWorld.clone())||null;const s=this.hostLayer.meshes.find(l=>l.userData.type===t.type&&l.userData.lod===t.lod),i=new F;return s==null||s.getMatrixAt(t.index,i),i}update(e,t){var s,i,o,n,a,l;if(this.time=t,this.zoneTexts.length){const h=this.engine.camera.position;for(const c of this.zoneTexts)c.material.opacity=.92*nn(h.distanceTo(c.position))}this.sky.material.uniforms.uTime.value=t,this.conduits&&(this.conduits.material.uniforms.uTime.value=t),(o=(i=(s=this.ground)==null?void 0:s.material)==null?void 0:i.uniforms)!=null&&o.uTime&&(this.ground.material.uniforms.uTime.value=t);for(const h of this.persistent.values())(n=h==null?void 0:h.update)==null||n.call(h,e,t);this.effects.update(e),this.particles.update(e);for(const h of this.infraMeshes||[])h.userData.spin&&(h.userData.spin.rotation.y=t*.08);if((a=this.attackerToken)!=null&&a.visible&&this.attackerTarget){const h=this.attackerToken.position;h.lerp(new D(...this.attackerTarget),1-Math.pow(.05,e)),h.y=this.attackerTarget[1]+Math.sin(t*2.4)*.18,this.attackerToken.rotation.y=t*2}if((l=this.selectionRing)!=null&&l.visible&&(this.selectionRing.rotation.y=t*.8),this.cones){const h=Math.min(1,(t-(this.forecastBorn||0))/(this.engine.reducedMotion?.01:.9));this.cones.forEach(c=>{c.material.uniforms.uTime.value=t,c.material.uniforms.uReveal.value=h})}this._lodTimer+=e,this._lodTimer>.25&&(this._lodTimer=0,this._updateLod()),this._updateHeat()}_updateLod(){if(!this.hostLayer||!this.instancing)return;const e=this.engine.camera.position,t=this.engine.quality.lodNear,s=new F;let i=0,o=0;const n=new Set;for(const a of Object.values(this.hostLayer.entries)){const h=Math.hypot(e.x-a.position[0],e.y-a.position[1],e.z-a.position[2])<t?"high":"low";if(h==="high"?i+=1:o+=1,h!==a.lod){a.lod=h,n.add(a.type);for(const c of this.hostLayer.meshes)c.userData.type===a.type&&(s.makeTranslation(a.position[0],a.position[1],a.position[2]),c.setMatrixAt(a.index,c.userData.lod===h?s:ut))}}for(const a of this.hostLayer.meshes)n.has(a.userData.type)&&(a.instanceMatrix.needsUpdate=!0);this.lodCounts={high:i,low:o},n.size&&this.debugView==="lod"&&this.session&&this.sync(this.session)}_updateHeat(){var t,s;const e=[];if((t=this.engine.effects)!=null&&t.heat&&((s=this.burning)!=null&&s.length)){const{w:i,h:o}=this.engine._size||{w:1,h:1};for(const n of this.burning.slice(-8)){const a=this.nodePosition(n,1),l=this.engine.project([a[0],a[1]+.6,a[2]]);if(!l.visible)continue;const h=this.engine.camera.position.distanceTo(new D(...a));e.push([l.x/i,1-l.y/o,Math.min(.12,2.2/Math.max(h,1))])}}this.engine.heatSources=e}dispose(){var e,t,s,i,o;this.clearNetwork(),this.leaders.remove(),this.effects.dispose(),this.particles.dispose(),this.particles.points.removeFromParent(),(e=this.envMap)==null||e.dispose(),(t=this.linkTexture)==null||t.dispose(),(s=this.ground)==null||s.removeFromParent(),(o=(i=this.ground)==null?void 0:i.dispose)==null||o.call(i),this.root.removeFromParent()}}function Wt(r,e,t){const s=new zi,i=-r/2,o=-e/2;return s.moveTo(i+t,o),s.lineTo(i+r-t,o),s.quadraticCurveTo(i+r,o,i+r,o+t),s.lineTo(i+r,o+e-t),s.quadraticCurveTo(i+r,o+e,i+r-t,o+e),s.lineTo(i+t,o+e),s.quadraticCurveTo(i,o+e,i,o+e-t),s.lineTo(i,o+t),s.quadraticCurveTo(i,o,i+t,o),s}function gn(r){let e=0,t=0;for(const l of r)e+=l.attributes.position.count,t+=l.index.count;const s=new ge,i=["position","normal","aLink","aU","aLen"];for(const l of i){const h=r[0].attributes[l].itemSize,c=new Float32Array(e*h);let d=0;for(const f of r)c.set(f.attributes[l].array,d),d+=f.attributes[l].array.length;s.setAttribute(l,new I(c,h))}const o=new Uint32Array(t);let n=0,a=0;for(const l of r){const h=l.index.array;for(let c=0;c<h.length;c+=1)o[n+c]=h[c]+a;n+=h.length,a+=l.attributes.position.count}return s.setIndex(new I(o,1)),s.computeBoundingSphere(),s}function me(r){return String(r??"").replace(/[&<>"']/g,e=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[e])}export{Dn as A,Pn as B,Wi as C,fo as D,Mn as E,$ as K,kn as L,Sn as P,vs as Q,Ln as W,ms as a,gs as b,Me as c,eo as d,bo as e,ko as f,Q as g,we as h,jt as i,es as j,Vo as k,wn as l,qe as m,zn as n,Tn as o,_n as p,ct as q,qo as r,xt as s,Rn as t,Cn as u,Qe as v,bn as w,ln as x,An as y,En as z};
