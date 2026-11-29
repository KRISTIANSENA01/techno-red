const dns = require('node:dns');
const { Agent, setGlobalDispatcher } = require('undici');

const publicResolver = new dns.Resolver();
publicResolver.setServers(['1.1.1.1', '1.0.0.1']);

function lookupWithFallback(hostname, options, callback) {
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }

  const lookupOptions = options || {};
  dns.lookup(hostname, lookupOptions, (systemError, address, family) => {
    if (!systemError) {
      if (lookupOptions.all) {
        callback(null, address);
      } else {
        callback(null, address, family);
      }
      return;
    }

    if (!hostname.toLowerCase().endsWith('.supabase.co')) {
      callback(systemError);
      return;
    }

    publicResolver.resolve4(hostname, (resolverError, addresses) => {
      if (resolverError || !addresses?.length) {
        callback(systemError);
        return;
      }

      const resolved = addresses.map((resolvedAddress) => ({
        address: resolvedAddress,
        family: 4
      }));

      if (lookupOptions.all) {
        callback(null, resolved);
        return;
      }

      callback(null, resolved[0].address, resolved[0].family);
    });
  });
}

setGlobalDispatcher(new Agent({ connect: { lookup: lookupWithFallback } }));

module.exports = { lookupWithFallback };
