// A picture for the website: uploaded through /website/upload, which also
// adds it to Media. Used by pictures dropped onto the page builder and the
// ones added in Ask Pepper. A picture field is ImageField (pages/formParts.jsx).
export function uploadSiteImage(api, file, scope = 'shared') {
  return api.upload('/website/upload', file, { kind: 'images', scope })
}
