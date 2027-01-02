const WORDS = `
  Aacutesmall á Acircumflexsmall â Acute ´ Acutesmall ´ Adieresissmall ä AEsmall æ afii10063 г afii10064 б afii10192 д afii10831 п
  afii10832 т Agravesmall à ampersandsmall & anticlockwise ⟲ approxorequal ≊ archleftdown ↶ archrightdown ↷ Aringsmall å
  arrowaxisleft ← arrowaxisright → arrowbothv ↕ arrowdblbothv ⇕ arrowhorizex ⎯ arrowparrleftright ⇆ arrowparrrightleft ⇄
  arrowtailleft ↢ arrowtailright ↣ arrowtripleleft ⇚ arrowtripleright ⇛ arrowvertex ⏐ Asmall a asteriskcentered ∗ asuperior a
  Atildesmall ã axisshort − barshort ∣ beth ℶ between ≬ braceex ⎪ braceleftbt ⎩ braceleftmid ⎨ bracelefttp ⎧ bracerightbt ⎭
  bracerightmid ⎬ bracerighttp ⎫ bracketleftbt ⎣ bracketleftex ⎢ bracketlefttp ⎡ bracketrightbt ⎦ bracketrightex ⎥
  bracketrighttp ⎤ Brevesmall ˘ Bsmall b bsuperior b Caron ˇ Caronsmall ˇ Ccedillasmall ç Cedillasmall ¸ ceilingleft ⌈
  ceilingright ⌉ centinferior ¢ centoldstyle ¢ centsuperior ¢ check ✓ circleasterisk ⊛ circledivide ⊘ circledot ⊙ circleequal ⊜
  circleminus ⊖ circleR ® circlering ⊚ circleS Ⓢ Circumflexsmall ˆ clockwise ⟳ commainferior , commasuperior , complement ∁
  compwordmark \u200c coproduct ⨿ copyrightsans © copyrightserif © Csmall c ct ct curlyleft ↫ curlyright ↬ cwm \u200c cyrBreve ˘
  cyrbreve ˘ daleth ℸ Dbar Đ dbar đ dblarrowdwn ⇊ dblarrowheadleft ↞ dblarrowheadright ↠ dblarrowup ⇈ dblbracketleft ⟦
  dblbracketright ⟧ defines ≜ diamondmath ⋄ diamondsolid ♦ Dieresis ¨ Dieresissmall ¨ difference ≏ Digamma ϝ dividemultiply ⋇
  dollarinferior $ dollaroldstyle $ dollarsuperior $ Dotaccentsmall ˙ dotlessj ȷ dotplus ∔ downfall ⋎ downslope ⧹ Dsmall d
  dsuperior d Eacutesmall é Ecircumflexsmall ê Edieresissmall ë Egravesmall è eightoldstyle 8 epsilon1 ϵ epsiloninv ϶
  equaldotleftright ≒ equaldotrightleft ≓ equalorfollows ⋟ equalorgreater ⪖ equalorless ⪕ equalorprecedes ⋞ equalorsimilar ≂
  equalsdots ≑ equivasymptotic ≍ Esmall e esuperior e Ethsmall ð exclamdownsmall ¡ exclamsmall ! FFIsmall ffi FFLsmall ffl
  FFsmall ff Finv Ⅎ FIsmall fi fiveoldstyle 5 flat ♭ floorleft ⌊ floorright ⌋ FLsmall fl follownotdbleqv ⪺ follownotslnteql ⪶
  followornoteqvlnt ⋩ follows ≻ followsequal ⪰ followsorcurly ≽ followsorequal ≿ forces ⊩ forcesbar ⊪ fork ⋔ fouroldstyle 4
  frown ⌢ Fsmall f geomequivalent ≎ Germandbls SS Germandblssmall ss Gmir ⅁ Grave \u0060 Gravesmall \u0060 greaterdbleqlless ⪌
  greaterdblequal ≧ greaterdot ⋗ greaterlessequal ⋛ greatermuch ≫ greaternotdblequal ⪊ greaternotequal ⪈ greaterorapproxeql ⪆
  greaterorequalslant ⩾ greaterornotdbleql ≩ greaterornotequal ≩ greaterornotsimilar ⋧ greaterorsimilar ≳ Gsmall g
  harpoondownleft ⇃ harpoondownright ⇂ harpoonleftright ⇌ harpoonrightleft ⇋ harpoonupleft ↿ harpoonupright ↾ Hsmall h
  Hungarumlaut ˝ Hungarumlautsmall ˝ hyphenchar - hypheninferior - hyphensuperior - Iacutesmall í Icircumflexsmall î
  Idieresissmall ï Ifractur ℑ Igravesmall ì integerdivide ∖ integralex ⎮ interrobang ‽ interrobangdown ⸘ intersectiondbl ⋒
  intersectionsq ⊓ Ismall i isuperior i Jsmall j Ksmall k latticetop ⊤ lessdbleqlgreater ⪋ lessdblequal ≦ lessdot ⋖
  lessequalgreater ⋚ lessmuch ≪ lessnotdblequal ⪉ lessnotequal ⪇ lessorapproxeql ⪅ lessorequalslant ⩽ lessornotdbleql ≨
  lessornotequal ≨ lessornotsimilar ⋦ lessorsimilar ≲ LL LL ll ll longdbls ſſ longsh ſh longsi ſi longsl ſl longst ſt lscript ℓ
  Lslashsmall ł Lsmall l lsuperior l Macron \u00af Macronsmall \u00af maichattawalowleftthai \u0e4b maichattawalowrightthai \u0e4b
  maichattawaupperleftthai \u0e4b maieklowleftthai \u0e48 maieklowrightthai \u0e48 maiekupperleftthai \u0e48
  maihanakatleftthai \u0e31 maitaikhuleftthai \u0e47 maitholowleftthai \u0e49 maitholowrightthai \u0e49 maithoupperleftthai \u0e49
  maitrilowleftthai \u0e4a maitrilowrightthai \u0e4a maitriupperleftthai \u0e4a maltesecross ✠ measuredangle ∡ Msmall m
  msuperior m mu1 µ multicloseleft ⋉ multicloseright ⋊ multimap ⊸ multiopenleft ⋋ multiopenright ⋌ nand ⊼ natural ♮
  negationslash \u0338 Ng Ŋ ng ŋ nikhahitleftthai \u0e4d nineoldstyle 9 notapproxequal ≇ notarrowboth ↮ notarrowleft ↚
  notarrowright ↛ notbar ∤ notdblarrowboth ⇎ notdblarrowleft ⇍ notdblarrowright ⇏ notexistential ∄ notfollows ⊁
  notfollowsoreql ⪰\u0338 notforces ⊮ notforcesextra ⊯ notgreaterdblequal ≧\u0338 notgreaterequal ≱ notgreaterorslnteql ⩾\u0338
  notlessdblequal ≦\u0338 notlessequal ≰ notlessorslnteql ⩽\u0338 notprecedesoreql ⪯\u0338 notsatisfies ⊭ notshortbar ∤
  notshortparallel ∦ notsimilar ≁ notsubseteql ⊈ notsubsetordbleql ⫅\u0338 notsubsetoreql ⊊ notsuperseteql ⊉
  notsupersetordbleql ⫆\u0338 notsupersetoreql ⊋ nottriangeqlleft ⋬ nottriangeqlright ⋭ nottriangleleft ⋪ nottriangleright ⋫
  notturnstile ⊬ Nsmall n Ntildesmall ñ Oacutesmall ó Ocircumflexsmall ô Odieresissmall ö OEsmall œ Ogoneksmall ˛ Ogravesmall ò
  omega1 ϖ Omegainv ℧ onefitted 1 oneoldstyle 1 orunderscore ⊻ Oslashsmall ø Osmall o osuperior o Otildesmall õ owner ∋
  parallelshort ∥ parenleftbt ⎝ parenleftex ⎜ parenlefttp ⎛ parenrightbt ⎠ parenrightex ⎟ parenrighttp ⎞ periodinferior .
  periodsuperior . perpcorrespond ⩞ pertenthousand ‱ phi1 ϕ pi1 ϖ planckover2pi ℏ planckover2pi1 ℏ precedenotdbleqv ⪹
  precedenotslnteql ⪵ precedeornoteqvlnt ⋨ precedesequal ⪯ precedesorcurly ≼ precedesorequal ≾ primereverse ‵ Psmall p punctdash —
  Qsmall q questiondownsmall ¿ questionsmall ? radicalex ‾ rangedash – registersans ® registerserif ® revasymptequal ⋍
  revsimilar ∽ Rfractur ℜ rho1 ϱ rightanglene ⌝ rightanglenw ⌜ rightanglese ⌟ rightanglesw ⌞ ringinequal ≖ Ringsmall ˚ Rsmall r
  rsuperior r rupiah ₨ saraiileftthai \u0e35 saraileftthai \u0e34 saraueeleftthai \u0e37 saraueleftthai \u0e36 satisfies ⊨
  Scaronsmall š sevenoldstyle 7 sharp ♯ shiftleft ↰ shiftright ↱ sigma1 ς similarequal ≃ sixoldstyle 6 slurabove ⌢ slurbelow ⌣
  smile ⌣ sphericalangle ∢ square □ squaredot ⊡ squareimage ⊏ squareminus ⊟ squaremultiply ⊠ squareoriginal ⊐ squareplus ⊞
  squaresmallsolid · squaresolid ■ squiggleleftright ↭ squiggleright ⇝ SS SS Ssmall s SSsmall ss ssuperior s st st star ⋆
  subsetdbl ⋐ subsetdblequal ⫅ subsetnoteql ⊊ subsetornotdbleql ⫋ subsetornoteql ⫋ subsetsqequal ⊑ supersetdbl ⋑
  supersetdblequal ⫆ supersetnoteql ⊋ supersetornotdbleql ⫌ supersetornoteql ⫌ supersetsqequal ⊒ thanthakhatlowleftthai \u0e4c
  thanthakhatlowrightthai \u0e4c thanthakhatupperleftthai \u0e4c theta1 ϑ Thornsmall þ threeoldstyle 3 threequartersemdash —
  Tildesmall ˜ trademarksans ™ trademarkserif ™ triangle △ triangledownsld ▼ triangleinv ▽ triangleleft ◁ triangleleftequal ⊴
  triangleleftsld ◀ triangleright ▷ trianglerightequal ⊵ trianglerightsld ▶ trianglesolid ▲ Tsmall t tsuperior t turnstileleft ⊢
  turnstileright ⊣ twooldstyle 2 Uacutesmall ú Ucircumflexsmall û Udieresissmall ü Ugravesmall ù uniondbl ⋓ unionmulti ⊎ unionsq ⊔
  uprise ⋏ Upsilon1 ϒ upslope ⧸ Usmall u vector \u20d7 visiblespace ␣ visualspace ␣ Vsmall v wreathproduct ≀ Wsmall w Xsmall x
  Yacutesmall ý Ydieresissmall ÿ Yen ¥ Ysmall y Zcaronsmall ž zerooldstyle 0 Zsmall z
`.trim().split(/\s+/);

/**
 * What fonts call their letters and signs where pdf.js 6.5 does not know what that is, each name with what it stands for:
 *
 * - The signs for formulas in the fonts of TeX. pdf.js takes the number of such a sign for a letter: "⌊x⌋" is read as "bxc".
 * - Small capitals, old figures, the pieces of large brackets and the like. For these it knows only a number of their own that no
 *   writing has (from U+E000 to U+F8FF), so nobody who looks for "12" finds one that is written in old figures.
 * - `theta1` and a few more that it does know, because most names with a number only count the letters of a document.
 *
 * The next version of pdf.js knows most of them (mozilla/pdf.js#5825b52). They stand on the lists that pdfTeX and lcdf-typetools
 * have for the same purpose, `glyphtounicode.tex` and `texglyphlist.txt`, or LaTeX has a command for the sign.
 *
 * No program counts its letters with such names. So what is called by one of them is that, whatever else a font says or does not say.
 */
export const NAMED: ReadonlyMap<string, string> = new Map(WORDS.flatMap((name, index) => (index % 2 === 0 ? [[name, WORDS[index + 1]!]] : [])));
