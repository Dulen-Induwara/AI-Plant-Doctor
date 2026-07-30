const Auth = {
  getToken: () => localStorage.getItem('apd_token'),
  setToken: (token) => localStorage.setItem('apd_token', token),
  getUser: () => JSON.parse(localStorage.getItem('apd_user') || 'null'),
  setUser: (user) => localStorage.setItem('apd_user', JSON.stringify(user)),
  logout: () => {
    localStorage.removeItem('apd_token');
    localStorage.removeItem('apd_user');
    window.location.href = 'signin.html';
  },
  protect: () => {
    if (!Auth.getToken()) {
      window.location.href = 'signin.html';
    }
  }
};