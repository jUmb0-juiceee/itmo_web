async function authPost(request, api, action, data) {
    const csrf = await request.get(api + '/auth/csrf');
    if (!csrf.ok()) throw new Error('CSRF endpoint: ' + csrf.status());
    const {token} = await csrf.json();
    return request.post(api + '/auth/' + action, {headers: {'X-XSRF-TOKEN': token}, ...(data === undefined ? {} : {data})});
}
module.exports = {authPost};
