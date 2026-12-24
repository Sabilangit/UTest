const app = document.getElementById('app');

function navigate(path) {
  window.history.pushState({}, '', path);
  render();
}

document.addEventListener('click', (e) => {
  const link = e.target.closest('a[data-nav]');
  if (link) {
    e.preventDefault();
    navigate(link.getAttribute('href'));
  }
});

document.getElementById('btn-logout-trap')?.addEventListener('click', () => {
  navigate('/login');
});

const drawerEl = document.getElementById('demo-left-drawer');
const drawerBackdrop = document.getElementById('demo-drawer-backdrop');
function setDrawerOpen(open) {
  drawerEl?.classList.toggle('open', open);
  drawerBackdrop?.classList.toggle('open', open);
}
document.getElementById('btn-open-drawer')?.addEventListener('click', () => setDrawerOpen(true));
document.getElementById('btn-close-drawer')?.addEventListener('click', () => setDrawerOpen(false));
drawerBackdrop?.addEventListener('click', () => setDrawerOpen(false));
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') setDrawerOpen(false);
});

window.addEventListener('popstate', render);

function render() {
  const path = window.location.pathname;

  if (path === '/' || path === '/login') {
    app.innerHTML = `
      <div class="card">
        <h2>Masuk ke Toko Demo</h2>
        <form id="login-form">
          <label>Email</label>
          <input type="email" required placeholder="pembeli@demo.local" />
          <label>Password</label>
          <input type="password" required placeholder="••••••••" />
          <button type="submit" class="btn">Masuk</button>
        </form>
      </div>
    `;
    document.getElementById('login-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      navigate('/products');
    });
    return;
  }

  if (path === '/products') {
    app.innerHTML = `
      <div class="promo-banner-static">Promo Spesial Hari Ini — Diskon Hingga 50% (Banner Non-Interaktif)</div>
      <div id="cart-toast"></div>
      <div class="card">
        <h3>Sneakers Minimalis</h3>
        <p>Rp 450.000</p>
        <button type="button" class="btn btn-add-cart" data-testid="add-to-cart">Tambah ke Keranjang</button>
      </div>
    `;
    document.querySelector('.btn-add-cart')?.addEventListener('click', () => {
      const toast = document.getElementById('cart-toast');
      if (toast) {
        toast.innerHTML = `<div class="toast-cart-success">✓ Produk berhasil ditambahkan ke keranjang!</div>`;
      }
    });
    return;
  }

  if (path === '/checkout') {
    app.innerHTML = `
      <div class="card">
        <h2>Checkout Pesanan</h2>
        <p>1x Sneakers Minimalis — Rp 450.000</p>
        <button type="button" class="btn" id="btn-confirm-order">Konfirmasi Pesanan</button>
      </div>
    `;
    document.getElementById('btn-confirm-order')?.addEventListener('click', () => {
      navigate('/order-confirmed');
    });
    return;
  }

  if (path === '/order-confirmed') {
    app.innerHTML = `
      <div class="card">
        <h2>Pesanan Dikonfirmasi!</h2>
        <p>Terima kasih telah berbelanja di Toko Demo.</p>
      </div>
    `;
    return;
  }

  app.innerHTML = `
    <div class="card">
      <h2>Tentang Toko Demo</h2>
      <p>Halaman ini berada di luar jalur tugas utama.</p>
    </div>
  `;
}

render();
