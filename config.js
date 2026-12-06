// Public settings. The publishable key is safe in the browser: every table is locked to signed-in users.
window.APP_CONFIG = {
  url: 'https://dkfjgmrjbkkovjlfkmhy.supabase.co',
  key: 'sb_publishable_9wQA92cVLwj3tm97VHt3aA_HP3jubCr',
  people: [ { name: 'Lee', email: 'lee@inventory.local' }, { name: 'Habeeb', email: 'habeeb@inventory.local' } ],
  // Purchase cost per box (master rulebook). Used until category_costs is applied in the database. null = no price yet.
  categoryCosts: { Regular: 500, Real: 800, PT: 800, Crush: 900, Slims: null }
};
