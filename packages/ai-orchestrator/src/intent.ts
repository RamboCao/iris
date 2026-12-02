/**
 * Classifies a natural-language user prompt into:
 * - 'color_grade': non-destructive Lightroom-style sliders, curves, HSL, calibration, and universal masks
 * - 'pixel_edit': generative pixel manipulation (adding/removing objects, replacing sky/background, etc.)
 */
export function detectAIEditIntent(prompt: string, hasReferencePhoto = false): 'color_grade' | 'pixel_edit' {
  const text = prompt.trim();
  if (!text) return 'color_grade';
  if (hasReferencePhoto && !/(把.*放|加上一|放一|消除|P掉|p掉|去除路人|换背景)/i.test(text)) {
    return 'color_grade';
  }

  // Explicit darkroom / grading terms should stay in non-destructive color grading unless combined with object addition/removal
  const hasExplicitObjectPixelAction =
    /(放一|放只|放个|加上一|加一只|加只|加一个(?!控制点|蒙版|渐变|暗角|滤镜|S曲线|s曲线|曲线)|画一|画只|画个|添加一|P掉|p掉|消除|擦除|抹掉|去掉(?!黄|紫|品红|杂色|灰|雾|色偏|绿偏|偏色|暗角)|移除(?!蒙版)|去掉路人|去路人|去杂物|去掉电线|去掉水印|换成.*(?:极光|星空|银河|烟花|彩虹|雪|海|云海|樱花|城市|沙漠)|换个背景|换背景|加只|加条|加朵|加轮|加架|加艘|小猫|猫咪|小狗|飞鸟|热气球|人物|路人|帐篷|彩虹|极光|烟花|月亮|飞碟)/i.test(
      text,
    ) ||
    /\b(put a|place a|add a (?!mask|gradient|control point|vignette|curve)|insert a|draw a|remove the (?!haze|tint|cast|vignette)|erase|inpaint|replace .* with|change background|kitten|cat|dog|person|people|passerby|rainbow|aurora)\b/i.test(
      text,
    );

  if (hasExplicitObjectPixelAction) {
    return 'pixel_edit';
  }

  return 'color_grade';
}
