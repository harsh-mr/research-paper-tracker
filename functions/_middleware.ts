export const onRequest: PagesFunction = async (context) => {
  const url = new URL(context.request.url);
  if (url.hostname === 'www.quantafeed.com') {
    url.hostname = 'quantafeed.com';
    return Response.redirect(url.toString(), 301);
  }
  return context.next();
};
