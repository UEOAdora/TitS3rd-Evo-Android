#include "eval.hpp"
#include <cassert>

int main(){
    ScenarioState state;
    Expression entry{{"a66","n26","=="}};
    assert(!entry.eval({},state));
    state.system[66]=26;
    assert(entry.eval({},state));
    state.globals[66]=-7;
    state.character[(4u<<8)|66]=33;
    state.character[0xffffff]=9;
    Expression mixed{{"c1090","g66","+","a66","=="}};
    assert(mixed.eval({},state));
    assert(Expression{{"c16777215"}}.eval({},state)==9);
    assert(Expression{{"c1346"}}.eval({},state)==0);
    for(auto bad:{"a256","g-1","c16777216","c","a1x"}){
        try{Expression{{bad}}.eval({},state);assert(false);}
        catch(const std::runtime_error&){}
    }
}
