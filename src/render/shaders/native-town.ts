/**
 * A native town pass has exactly one normalized colour attachment. The two passes share the
 * original shader and coverage rules, including dissolving leaves and a vessel cut by the shore.
 */
export function singleTownOutput(fragment: string): string {
  return '#define SINGLE_TOWN_OUTPUT\n' + fragment
    .replace('layout(location = 0) out vec4 oColor;', 'layout(location = 0) out vec4 townPixel; uniform bool uTownIds; vec4 oColor = vec4(0.0);')
    .replace('layout(location = 1) out vec4 oId;', 'vec4 oId = vec4(0.0);')
    .replace('void main()', 'void shadeTown()')
    + '\nvoid main() { shadeTown(); townPixel = uTownIds ? oId : oColor; }\n';
}
