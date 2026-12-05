# What a phone does: open the plain door, fetch the setup certificate, then talk over the encrypted door.
K=linuxtestkey0123456789ab
R="--resolve hyperspace.local:7778:127.0.0.1"
echo "plain door:   $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:7777/renderer/phone.html)"
echo "setup cert:   $(curl -s -o /tmp/ca.cer -w '%{http_code}' http://127.0.0.1:7777/setup/hyperspace-ca.cer) $(openssl x509 -inform DER -in /tmp/ca.cer -noout -subject 2>/dev/null)"
openssl x509 -inform DER -in /tmp/ca.cer -out /tmp/ca.pem 2>/dev/null
echo "secure door:  $(curl -s --cacert /tmp/ca.pem $R -o /dev/null -w '%{http_code}' https://hyperspace.local:7778/renderer/phone.html)"
call() { curl -s --cacert /tmp/ca.pem $R -H "x-hs-key: $K" -H 'content-type: application/json' -d "$1" https://hyperspace.local:7778/api/call | head -c 400; echo; }
echo "wrong key:    $(curl -s --cacert /tmp/ca.pem $R -H 'x-hs-key: nope' -d '{"name":"core","args":["status"]}' https://hyperspace.local:7778/api/call | head -c 100)"
echo "core status:  $(call '{"name":"core","args":["status"]}')"
echo "media:        $(call '{"name":"core","args":["media.get"]}')"
echo "volume:       $(call '{"name":"core","args":["audio.getVolume"]}')"
